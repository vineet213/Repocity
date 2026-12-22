import { assembleCity, MAX_SOURCE_BYTES, selectSources, type SourceEntry } from '../assemble.ts';
import { replaceLoneSurrogates } from '../files.ts';
import { isCount, isObject, type JsonObject } from '../json.ts';
import { isCommitSha, isPullNumber, isRepoRef } from '../parseInput.ts';
import {
  RepoCityError, type CitySnapshot, type LoadProgress, type LoadStage, type PullFile, type PullFileStatus, type PullRequest, type RepoRef,
} from '../types.ts';
import { createClient, type GitHubClient } from './client.ts';
import { runPool } from './pool.ts';

export interface LoadOptions {
  /** Only ever sent to https://api.github.com. */
  token?: string;
  signal?: AbortSignal;
  onProgress?: (p: LoadProgress) => void;
  fetch?: typeof globalThis.fetch;
  /** False skips the commit sample and saves its requests. Every file then has 0 changes. Default true. */
  history?: boolean;
}

const COMMIT_SAMPLE = 15;
const COMMIT_SAMPLE_WITH_TOKEN = 30;
const MAX_SOURCE_FILES = 400;
const MAX_TOTAL_SOURCE_BYTES = 20_000_000;
const MAX_TREE_ENTRIES = 200_000;
const CONCURRENCY = 8;
const PULL_PAGE_SIZE = 100;
const MAX_PULL_PAGES = 10;
/** Git allows longer paths, but nobody reads them. */
const MAX_PULL_PATH_LENGTH = 4096;

type Report = (stage: LoadStage, done: number, total: number) => void;

function badResponse(what: string): RepoCityError {
  return new RepoCityError('bad-response', `GitHub sent an unexpected answer for the ${what}.`);
}

function text(value: unknown, maxLength: number): string | null {
  return typeof value === 'string' ? replaceLoneSurrogates(value.slice(0, maxLength)) : null;
}

function checkRef(ref: RepoRef): void {
  if (!isRepoRef(ref)) throw new RepoCityError('invalid-input', 'That is not a valid GitHub repository name.');
}

interface RepositoryInfo { ref: RepoRef; description: string | null; defaultBranch: string; stars: number | null }

async function fetchRepository(client: GitHubClient, { owner, name }: RepoRef): Promise<RepositoryInfo> {
  const json = await client.getJson(['repos', owner, name]);
  if (!isObject(json) || !isObject(json['owner'])) throw badResponse('repository');
  // A renamed repository redirects, so later requests use the name GitHub answered with.
  const ref = { owner: text(json['owner']['login'], 100) ?? '', name: text(json['name'], 200) ?? '' };
  const defaultBranch = text(json['default_branch'], 255);
  if (!isRepoRef(ref) || !defaultBranch) throw badResponse('repository');
  if (json['private'] === true) throw new RepoCityError('unauthorized', 'RepoCity only reads public repositories.');
  return {
    ref,
    defaultBranch,
    description: text(json['description'], 1000),
    stars: isCount(json['stargazers_count']) ? json['stargazers_count'] : null,
  };
}

interface CommitInfo { sha: string; isMerge: boolean }

async function fetchCommits(
  client: GitHubClient, { ref, defaultBranch }: RepositoryInfo, limit: number,
): Promise<{ head: string; commits: CommitInfo[] }> {
  const json = await client.getJson(['repos', ref.owner, ref.name, 'commits'], { sha: defaultBranch, per_page: limit });
  if (!Array.isArray(json)) throw badResponse('commit list');
  const commits = json.slice(0, limit).flatMap((commit: unknown): CommitInfo[] => {
    if (!isObject(commit) || typeof commit['sha'] !== 'string' || !isCommitSha(commit['sha'])) return [];
    return [{ sha: commit['sha'], isMerge: Array.isArray(commit['parents']) && commit['parents'].length > 1 }];
  });
  if (json.length === 0) throw new RepoCityError('empty-repository', 'This repository has no commits yet.');
  const [head] = commits;
  if (!head) throw badResponse('commit list');
  return { head: head.sha, commits };
}

/** Regular files only: symlinks (mode 120000) and submodules (type commit) have no contents of their own. */
function readTreeEntry(value: unknown): SourceEntry[] {
  if (!isObject(value) || value['type'] !== 'blob' || (value['mode'] !== '100644' && value['mode'] !== '100755')) return [];
  const { path, size } = value;
  return typeof path === 'string' && isCount(size) ? [{ path, size }] : [];
}

async function fetchTree(client: GitHubClient, { owner, name }: RepoRef, sha: string): Promise<{ entries: SourceEntry[]; truncated: boolean }> {
  const json = await client.getJson(['repos', owner, name, 'git', 'trees', sha], { recursive: 1 });
  if (!isObject(json) || !Array.isArray(json['tree'])) throw badResponse('file list');
  const unique = new Map(json['tree'].slice(0, MAX_TREE_ENTRIES).flatMap(readTreeEntry).map((entry) => [entry.path, entry]));
  if (unique.size === 0) throw new RepoCityError('empty-repository', 'This repository has no files.');
  return { entries: [...unique.values()], truncated: json['truncated'] === true || json['tree'].length > MAX_TREE_ENTRIES };
}

/** Counts how often each file changed. History is optional: whatever fails is simply not counted. */
async function sampleChanges(
  client: GitHubClient, { owner, name }: RepoRef, commits: readonly CommitInfo[], sampleSize: number, report: Report,
): Promise<{ changes: Map<string, number>; commitsSampled: number }> {
  const affordable = Math.min(sampleSize, client.remainingRequests() ?? sampleSize);
  // A merge repeats the files of the commits it brings in.
  const sample = commits.filter(({ isMerge }) => !isMerge).slice(0, affordable);
  const changes = new Map<string, number>();
  let commitsSampled = 0;
  let done = 0;
  report('history', 0, sample.length);
  await runPool(sample, CONCURRENCY, async ({ sha }) => {
    try {
      const json = await client.getJson(['repos', owner, name, 'commits', sha]);
      if (isObject(json) && Array.isArray(json['files'])) {
        const paths = new Set(json['files'].map((file: unknown) => (isObject(file) ? file['filename'] : null)));
        for (const path of paths) if (typeof path === 'string') changes.set(path, (changes.get(path) ?? 0) + 1);
        commitsSampled += 1;
      }
    } catch (error) {
      if (!(error instanceof RepoCityError) || error.code === 'aborted') throw error;
      if (error.code === 'rate-limited') return false;
    }
    done += 1;
    report('history', done, sample.length);
    return true;
  });
  return { changes, commitsSampled };
}

/** Reads what it can. A file that fails to load is reported as not analysed. */
async function fetchSources(
  client: GitHubClient, { owner, name }: RepoRef, sha: string, wanted: readonly SourceEntry[], report: Report,
): Promise<Map<string, string>> {
  let budget = MAX_TOTAL_SOURCE_BYTES;
  const affordable = wanted.filter(({ size }) => (budget -= size) >= 0);
  const sources = new Map<string, string>();
  let done = 0;
  report('sources', 0, affordable.length);
  await runPool(affordable, CONCURRENCY, async ({ path }) => {
    try {
      const source = await client.getRawFile(owner, name, sha, path, MAX_SOURCE_BYTES);
      if (source !== null) sources.set(path, source);
    } catch (error) {
      if (!(error instanceof RepoCityError) || error.code === 'aborted') throw error;
      if (error.code === 'rate-limited') return false;
    }
    done += 1;
    report('sources', done, affordable.length);
    return true;
  });
  return sources;
}

/** Uses three API requests plus one per sampled commit. File contents do not count against the API limit. */
export async function loadRepository(ref: RepoRef, options: LoadOptions = {}): Promise<CitySnapshot> {
  checkRef(ref);
  const client = createClient(options);
  const report: Report = (stage, done, total) => options.onProgress?.({ stage, done, total });

  const withHistory = options.history ?? true;
  report('repository', 0, 1);
  const repository = await fetchRepository(client, ref);
  const { head, commits } = await fetchCommits(client, repository, withHistory ? 100 : 1);
  report('repository', 1, 1);

  report('tree', 0, 1);
  const { entries, truncated } = await fetchTree(client, repository.ref, head);
  report('tree', 1, 1);

  const sampleSize = options.token?.trim() ? COMMIT_SAMPLE_WITH_TOKEN : COMMIT_SAMPLE;
  const { changes, commitsSampled } = withHistory
    ? await sampleChanges(client, repository.ref, commits, sampleSize, report)
    : { changes: new Map<string, number>(), commitsSampled: 0 };
  const sources = await fetchSources(client, repository.ref, head, selectSources(entries, changes, MAX_SOURCE_FILES), report);

  report('graph', 0, 1);
  const city = assembleCity({
    meta: {
      ...repository.ref,
      description: repository.description,
      defaultBranch: repository.defaultBranch,
      commitSha: head,
      stars: repository.stars,
      source: 'live',
      fetchedAt: new Date().toISOString(),
    },
    entries,
    treeTruncated: truncated,
    sources,
    changes,
    commitsSampled,
  });
  report('graph', 1, 1);
  return city;
}

const PULL_STATUSES = new Map<unknown, PullFileStatus>([
  ['added', 'added'], ['modified', 'modified'], ['removed', 'removed'], ['renamed', 'renamed'],
]);

/** Shortened where needed, and marked so that nobody takes the result for the full path. */
function pullPath(value: string): string {
  return value.length > MAX_PULL_PATH_LENGTH ? `${text(value, MAX_PULL_PATH_LENGTH) ?? ''}\u2026 (shortened)` : replaceLoneSurrogates(value);
}

/**
 * Accepts names that no city file may have, such as ones with control characters. Leaving
 * such a file out would let the author of a pull request hide it from the report.
 */
function readPullFile(value: unknown): PullFile {
  if (!isObject(value) || typeof value['filename'] !== 'string') throw badResponse('changed files');
  const { filename, previous_filename: previousPath, additions, deletions } = value;
  const status = PULL_STATUSES.get(value['status']) ?? 'other';
  return {
    path: pullPath(filename),
    status,
    additions: isCount(additions) ? additions : 0,
    deletions: isCount(deletions) ? deletions : 0,
    ...(status === 'renamed' && typeof previousPath === 'string' ? { previousPath: pullPath(previousPath) } : {}),
  };
}

async function fetchPullFiles(client: GitHubClient, { owner, name }: RepoRef, number: number, expected: number): Promise<PullFile[]> {
  const files: PullFile[] = [];
  const pages = Math.min(MAX_PULL_PAGES, Math.ceil(expected / PULL_PAGE_SIZE));
  for (let page = 1; page <= pages; page += 1) {
    try {
      const json = await client.getJson(['repos', owner, name, 'pulls', number, 'files'], { per_page: PULL_PAGE_SIZE, page });
      if (!Array.isArray(json)) throw badResponse('changed files');
      files.push(...json.slice(0, PULL_PAGE_SIZE).map(readPullFile));
    } catch (error) {
      // Some pages are better than none; the caller marks the list as truncated.
      if (page > 1 && error instanceof RepoCityError && error.code === 'rate-limited') break;
      throw error;
    }
  }
  return files;
}

function readAuthor(json: JsonObject): string {
  // GitHub shows pull requests from deleted accounts as "ghost".
  return (isObject(json['user']) ? text(json['user']['login'], 100) : null) ?? 'ghost';
}

export async function loadPullRequest(ref: RepoRef, number: number, options: LoadOptions = {}): Promise<PullRequest> {
  checkRef(ref);
  if (!isPullNumber(number)) throw new RepoCityError('invalid-input', 'That is not a valid pull request number.');
  const client = createClient(options);
  const json = await client.getJson(['repos', ref.owner, ref.name, 'pulls', number]);
  if (!isObject(json) || json['number'] !== number || typeof json['title'] !== 'string' || !isCount(json['changed_files'])) {
    throw badResponse('pull request');
  }
  const expected = json['changed_files'];
  const files = await fetchPullFiles(client, ref, number, expected);
  return {
    number,
    title: text(json['title'], 500) ?? '',
    body: text(json['body'], 65_536) ?? '',
    author: readAuthor(json),
    draft: json['draft'] === true,
    url: `https://github.com/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.name)}/pull/${number}`,
    files,
    filesTruncated: expected > files.length,
  };
}
