import { assembleCity, MAX_SOURCE_BYTES, selectSources, type SourceEntry } from '../assemble.ts';
import { replaceLoneSurrogates } from '../files.ts';
import { isCount, isObject } from '../json.ts';
import { isCommitSha, isPullNumber, isRepoRef } from '../parseInput.ts';
import {
  RepoCityError, type CitySnapshot, type LoadProgress, type LoadStage, type PullFile, type PullRequest, type RepoRef,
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

/** Each commit costs a request, and there are only 60 an hour without a token. */
const COMMIT_SAMPLE = 8;
const COMMIT_SAMPLE_WITH_TOKEN = 30;
const REMAINING_SHARE = 6;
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

interface RepositoryInfo { ref: RepoRef; description: string | null; defaultBranch: string }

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

/** Fetches optional extras. One that fails is left out; reaching the rate limit ends the stage; only an abort ends the load. */
async function fetchEach<T>(stage: LoadStage, items: readonly T[], report: Report, fetchOne: (item: T) => Promise<void>): Promise<void> {
  let done = 0;
  report(stage, 0, items.length);
  await runPool(items, CONCURRENCY, async (item) => {
    try {
      await fetchOne(item);
    } catch (error) {
      if (!(error instanceof RepoCityError) || error.code === 'aborted') throw error;
      if (error.code === 'rate-limited') return false;
    }
    done += 1;
    report(stage, done, items.length);
    return true;
  });
}

/** Counts how often each file changed. */
async function sampleChanges(
  client: GitHubClient, { owner, name }: RepoRef, commits: readonly CommitInfo[], sampleSize: number, report: Report,
): Promise<{ changes: Map<string, number>; commitsSampled: number }> {
  // Spends a share of what is left, so a visitor's next repositories still load, with less history each time.
  const affordable = Math.min(sampleSize, Math.floor((client.remainingRequests() ?? Infinity) / REMAINING_SHARE));
  // A merge repeats the files of the commits it brings in.
  const sample = commits.filter(({ isMerge }) => !isMerge).slice(0, affordable);
  const changes = new Map<string, number>();
  let commitsSampled = 0;
  await fetchEach('history', sample, report, async ({ sha }) => {
    const json = await client.getJson(['repos', owner, name, 'commits', sha]);
    if (!isObject(json) || !Array.isArray(json['files'])) return;
    const paths = new Set(json['files'].map((file: unknown) => (isObject(file) ? file['filename'] : null)));
    for (const path of paths) if (typeof path === 'string') changes.set(path, (changes.get(path) ?? 0) + 1);
    commitsSampled += 1;
  });
  return { changes, commitsSampled };
}

async function fetchSources(
  client: GitHubClient, { owner, name }: RepoRef, sha: string, wanted: readonly SourceEntry[], report: Report,
): Promise<Map<string, string>> {
  let budget = MAX_TOTAL_SOURCE_BYTES;
  const affordable = wanted.filter(({ size }) => (budget -= size) >= 0);
  const sources = new Map<string, string>();
  await fetchEach('sources', affordable, report, async ({ path }) => {
    const source = await client.getRawFile(owner, name, sha, path, MAX_SOURCE_BYTES);
    if (source !== null) sources.set(path, source);
  });
  return sources;
}

/** Uses three API requests plus one per sampled commit. File contents do not count against the API limit. */
export async function loadRepository(ref: RepoRef, options: LoadOptions = {}): Promise<CitySnapshot> {
  checkRef(ref);
  const client = createClient(options);
  const report: Report = (stage, done, total) => options.onProgress?.({ stage, done, total });

  const fullSample = options.token?.trim() ? COMMIT_SAMPLE_WITH_TOKEN : COMMIT_SAMPLE;
  const sampleSize = options.history === false ? 0 : fullSample;
  report('repository', 0, 1);
  const repository = await fetchRepository(client, ref);
  const { head, commits } = await fetchCommits(client, repository, sampleSize === 0 ? 1 : 100);
  report('repository', 1, 1);

  report('tree', 0, 1);
  const { entries, truncated } = await fetchTree(client, repository.ref, head);
  report('tree', 1, 1);

  const { changes, commitsSampled } = await sampleChanges(client, repository.ref, commits, sampleSize, report);
  const sources = await fetchSources(client, repository.ref, head, selectSources(entries, changes, MAX_SOURCE_FILES), report);

  report('graph', 0, 1);
  const city = assembleCity({
    meta: {
      ...repository.ref,
      description: repository.description,
      defaultBranch: repository.defaultBranch,
      commitSha: head,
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

const PULL_STATUSES = ['added', 'modified', 'removed', 'renamed'] as const;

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
  const status = PULL_STATUSES.find((known) => known === value['status']) ?? 'other';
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
    // GitHub shows pull requests from deleted accounts as "ghost".
    author: (isObject(json['user']) ? text(json['user']['login'], 100) : null) ?? 'ghost',
    draft: json['draft'] === true,
    files,
    filesTruncated: expected > files.length,
  };
}
