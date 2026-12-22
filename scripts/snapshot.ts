/**
 * Builds a city from a local git clone, without the GitHub API and without running repository code.
 * Usage: npm run snapshot -- <local clone path> owner/name [out.json]
 */
import { isUtf8 } from 'node:buffer';
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { assembleCity, MAX_SOURCE_BYTES, selectSources, type SourceEntry } from '../src/core/assemble.ts';
import { runPool } from '../src/core/github/pool.ts';
import { isObject, parseJson } from '../src/core/json.ts';
import { MAX_CITY_FILES } from '../src/core/layout.ts';
import { parseGitHubInput } from '../src/core/parseInput.ts';
import { parseSnapshot } from '../src/core/snapshot.ts';
import { compareText } from '../src/core/text.ts';
import type { CitySnapshot } from '../src/core/types.ts';

const COMMIT_SAMPLE = 200;
const MAX_GIT_OUTPUT = 256 * 1024 * 1024;
/** Settings in the clone can name programs to run or servers to contact. These win over them. */
const SAFE_CONFIG = ['-c', 'protocol.allow=never', '-c', 'core.fsmonitor=false', '-c', 'log.showRoot=true'];
const SAFE_ENVIRONMENT = { GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' };
/** Starts a commit in the log. Git paths never begin with a slash, so no file name can imitate it. */
const COMMIT_MARK = '//';
const run = promisify(execFile);

type Git = (...args: string[]) => Promise<Buffer>;

function openClone(path: string): Git {
  return async (...args) => {
    const { stdout } = await run('git', [...SAFE_CONFIG, '-C', path, ...args], {
      maxBuffer: MAX_GIT_OUTPUT, encoding: 'buffer', env: { ...process.env, ...SAFE_ENVIRONMENT },
    });
    return stdout;
  };
}

function splitRecords(output: Buffer): Buffer[] {
  const records: Buffer[] = [];
  for (let start = 0; start < output.length;) {
    const end = output.indexOf(0, start);
    records.push(output.subarray(start, end < 0 ? output.length : end));
    start = end < 0 ? output.length : end + 1;
  }
  return records;
}

/**
 * Git file names are bytes. Two names that are not UTF-8 can decode to the same text, so they
 * become the empty path, which the city leaves out and counts as omitted.
 */
function decodeRecord(record: Buffer, prefixLength = 0): { prefix: string; path: string } {
  const path = record.subarray(prefixLength);
  return { prefix: record.toString('latin1', 0, prefixLength), path: isUtf8(path) ? path.toString('utf8') : '' };
}

interface TreeFile extends SourceEntry { blob: string }

async function listFiles(git: Git, commit: string): Promise<TreeFile[]> {
  return splitRecords(await git('ls-tree', '-r', '-l', '-z', commit)).flatMap((record): TreeFile[] => {
    const { prefix, path } = decodeRecord(record, record.indexOf('\t') + 1);
    const [, blob, size] = /^100(?:644|755) blob ([0-9a-f]+) +(\S+)\t$/.exec(prefix) ?? [];
    if (blob === undefined) return [];
    // Partial clones lack some contents, and git prints a word where the size should be.
    if (!/^\d+$/.test(size ?? '')) throw new Error('This clone is missing file contents. Clone again without --filter.');
    return [{ blob, size: Number(size), path }];
  });
}

async function isShallowClone(git: Git): Promise<boolean> {
  return (await git('rev-parse', '--is-shallow-repository')).toString().trim() === 'true';
}

async function countChanges(git: Git, commit: string, isShallow: boolean): Promise<{ changes: Map<string, number>; commitsSampled: number }> {
  const log = await git(
    'log', '--no-show-signature', '--no-merges', `--max-count=${COMMIT_SAMPLE}`, '--name-only', '-z', `--format=${COMMIT_MARK}%P`, commit,
  );
  const changes = new Map<string, number>();
  let commitsSampled = 0;
  let isCounted = false;
  let isFirstName = false;
  for (const record of splitRecords(log)) {
    const { path } = decodeRecord(record);
    if (path.startsWith(COMMIT_MARK)) {
      // At the edge of a shallow clone git cannot see the parent, and lists every file as new.
      isCounted = !(isShallow && path === COMMIT_MARK);
      if (isCounted) commitsSampled += 1;
      isFirstName = true;
      continue;
    }
    // Git puts a line break between the commit and its first file.
    const name = isFirstName ? path.replace(/^\n/, '') : path;
    isFirstName = false;
    if (isCounted) changes.set(name, (changes.get(name) ?? 0) + 1);
  }
  return { changes, commitsSampled };
}

/** Undefined for a time that has no four-digit year, which a commit can claim to be from. */
function utcDay(seconds: string): string | undefined {
  const date = new Date(Number(seconds) * 1000);
  const day = Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
  return /^\d{4}-/.test(day) ? day : undefined;
}

/**
 * The day each path first appeared, from the whole history. One rule covers every case: a path
 * gets the earliest author date, in UTC, among the commits that added it. A rename that git
 * detects passes on the date of the old path, so moving a folder does not make its files new.
 * A path that was deleted and added again keeps its first date.
 */
async function readFirstDays(git: Git, commit: string): Promise<Map<string, string>> {
  // Parents come first, so an old path has its date before a rename asks for it. --cc shows merges
  // only for files that match no parent, such as one added while resolving a conflict.
  const records = splitRecords(await git(
    'log', '--no-show-signature', '--topo-order', '--reverse', '--cc', '--name-status', '--find-renames', '-z', `--format=${COMMIT_MARK}%at`, commit,
  ));
  const firstDays = new Map<string, string>();
  const record = (path: string, day: string | undefined): void => {
    const known = firstDays.get(path);
    if (day !== undefined && (known === undefined || day < known)) firstDays.set(path, day);
  };
  let day: string | undefined;
  for (let index = 0; index < records.length;) {
    const field = (offset: number): string => decodeRecord(records[index + offset] ?? Buffer.alloc(0)).path;
    const status = field(0).trimStart();
    if (status === '') {
      // Between a commit and its files git writes a line break, or for a merge an empty record.
      index += 1;
    } else if (status.startsWith(COMMIT_MARK)) {
      day = utcDay(status.slice(COMMIT_MARK.length));
      index += 1;
    } else if (/^[RC]\d+$/.test(status)) {
      record(field(2), status.startsWith('R') ? firstDays.get(field(1)) ?? day : day);
      index += 3;
    } else {
      // A merge has one letter per parent.
      if (/^A+$/.test(status)) record(field(1), day);
      index += 2;
    }
  }
  return firstDays;
}

function readDescription(sources: ReadonlyMap<string, string>, pyproject: string | null): string | null {
  const manifest = parseJson(sources.get('package.json') ?? '');
  if (isObject(manifest) && typeof manifest['description'] === 'string') return manifest['description'].slice(0, 1000);
  return /^description = "([^"\\\n]{1,1000})"\s*$/m.exec(pyproject ?? '')?.[1] ?? null;
}

async function readDefaultBranch(git: Git): Promise<string> {
  try {
    return (await git('symbolic-ref', '--short', 'HEAD')).toString().trim();
  } catch {
    // A detached HEAD, as CI checkouts have, is on no branch.
    return 'HEAD';
  }
}

async function buildSnapshot(clonePath: string, owner: string, name: string): Promise<CitySnapshot> {
  const git = openClone(clonePath);
  const commitSha = (await git('rev-parse', '--verify', 'HEAD^{commit}')).toString().trim();
  const entries = await listFiles(git, commitSha);
  const isShallow = await isShallowClone(git);
  const { changes, commitsSampled } = await countChanges(git, commitSha, isShallow);

  /** Null for binary files. TextDecoder also drops a byte order mark, as it does on the site. */
  const read = async ({ blob }: TreeFile): Promise<string | null> => {
    const content = await git('cat-file', 'blob', blob);
    return content.includes(0) ? null : new TextDecoder().decode(content);
  };
  const sources = new Map<string, string>();
  // Unlike the site, a local clone has no request budget, so every eligible source file is read.
  await runPool(selectSources(entries, changes, MAX_CITY_FILES), 8, async (file) => {
    const source = await read(file);
    if (source !== null) sources.set(file.path, source);
    return true;
  });
  const pyproject = entries.find(({ path, size }) => path === 'pyproject.toml' && size <= MAX_SOURCE_BYTES);

  return assembleCity({
    meta: {
      owner,
      name,
      description: readDescription(sources, pyproject ? await read(pyproject) : null),
      defaultBranch: await readDefaultBranch(git),
      commitSha,
      stars: null,
      source: 'snapshot',
      fetchedAt: new Date().toISOString(),
    },
    entries,
    treeTruncated: false,
    sources,
    changes,
    commitsSampled,
    // A shallow clone would date every older file to the day the clone begins.
    ...(isShallow ? {} : { firstDays: await readFirstDays(git, commitSha) }),
  });
}

/** Adds or replaces this snapshot's line in the index.json next to it. */
async function updateIndex(outputPath: string, { meta, files }: CitySnapshot): Promise<void> {
  const indexPath = join(dirname(outputPath), 'index.json');
  const current = parseJson(await readFile(indexPath, 'utf8').catch(() => '[]'));
  if (!Array.isArray(current)) throw new Error(`${indexPath} does not contain a list.`);
  const file = basename(outputPath);
  const others = current.filter((entry: unknown) => isObject(entry) && typeof entry['file'] === 'string' && entry['file'] !== file);
  const entry = { file, owner: meta.owner, name: meta.name, description: meta.description, files: files.length };
  const index = [...others, entry].sort((a, b) => compareText(String(a.file), String(b.file)));
  await writeFile(indexPath, `${JSON.stringify(index, null, 2)}\n`);
}

async function main([clonePath, repository, output]: string[]): Promise<void> {
  const parsed = parseGitHubInput(repository ?? '');
  if (!clonePath || parsed?.kind !== 'repo') {
    throw new Error('Usage: npm run snapshot -- <local clone path> owner/name [out.json]');
  }
  const { owner, name } = parsed.ref;
  const outputPath = resolve(output ?? join('public', 'snapshots', `${owner}-${name}.json`.toLowerCase()));
  const city = await buildSnapshot(resolve(clonePath), owner, name);
  const json = JSON.stringify(city);
  parseSnapshot(JSON.parse(json));

  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${json}\n`);
  await updateIndex(outputPath, city);
  const { sourceFiles, sourceFilesAnalysed, commitsSampled } = city.coverage;
  console.log(
    `${outputPath}: ${city.files.length} files, ${city.edges.length} imports, ` +
    `${sourceFilesAnalysed}/${sourceFiles} source files read, ${commitsSampled} commits, ${Math.ceil(json.length / 1000)} KB`,
  );
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
