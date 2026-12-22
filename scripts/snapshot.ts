/**
 * Builds a city from a local git clone, without the GitHub API and without running repository code.
 * Usage: npm run snapshot -- <local clone path> owner/name [out.json]
 */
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
const run = promisify(execFile);

type Git = (...args: string[]) => Promise<string>;

function openClone(path: string): Git {
  return async (...args) => {
    const { stdout } = await run('git', ['-C', path, ...args], { maxBuffer: MAX_GIT_OUTPUT, encoding: 'utf8' });
    return stdout;
  };
}

interface TreeFile extends SourceEntry { blob: string }

async function listFiles(git: Git, commit: string): Promise<TreeFile[]> {
  const records = (await git('ls-tree', '-r', '-l', '-z', commit)).split('\0');
  return records.flatMap((record): TreeFile[] => {
    const match = /^100(?:644|755) blob ([0-9a-f]+) +(\d+)\t(.+)$/s.exec(record);
    return match ? [{ blob: match[1] ?? '', size: Number(match[2]), path: match[3] ?? '' }] : [];
  });
}

async function countChanges(git: Git, commit: string): Promise<{ changes: Map<string, number>; commitsSampled: number }> {
  const isShallow = (await git('rev-parse', '--is-shallow-repository')).trim() === 'true';
  const log = await git('log', '--no-merges', `--max-count=${COMMIT_SAMPLE}`, '--name-only', '-z', '--format=%x01%P%x02', commit);
  const changes = new Map<string, number>();
  let commitsSampled = 0;
  for (const record of log.split('\u0001').slice(1)) {
    const [parents = '', names = ''] = record.split('\u0002');
    // At the edge of a shallow clone git cannot see the parent, and lists every file as new.
    if (isShallow && parents === '') continue;
    commitsSampled += 1;
    const paths = new Set(names.split('\0').map((name) => name.replace(/^\n/, '')).filter((name) => name !== ''));
    for (const path of paths) changes.set(path, (changes.get(path) ?? 0) + 1);
  }
  return { changes, commitsSampled };
}

function readDescription(sources: ReadonlyMap<string, string>, pyproject: string | null): string | null {
  const manifest = parseJson(sources.get('package.json') ?? '');
  if (isObject(manifest) && typeof manifest['description'] === 'string') return manifest['description'].slice(0, 1000);
  return /^description = "([^"\\\n]{1,1000})"\s*$/m.exec(pyproject ?? '')?.[1] ?? null;
}

async function buildSnapshot(clonePath: string, owner: string, name: string): Promise<CitySnapshot> {
  const git = openClone(clonePath);
  const commitSha = (await git('rev-parse', '--verify', 'HEAD^{commit}')).trim();
  const entries = await listFiles(git, commitSha);
  const { changes, commitsSampled } = await countChanges(git, commitSha);

  const blobs = new Map(entries.map(({ path, blob }) => [path, blob]));
  const show = (path: string): Promise<string> => git('show', blobs.get(path) ?? `${commitSha}:${path}`);
  const sources = new Map<string, string>();
  // Unlike the site, a local clone has no request budget, so every eligible source file is read.
  await runPool(selectSources(entries, changes, MAX_CITY_FILES), 8, async ({ path }) => {
    const source = await show(path);
    if (Buffer.byteLength(source) <= MAX_SOURCE_BYTES && !source.includes('\0')) sources.set(path, source);
    return true;
  });
  const pyproject = blobs.has('pyproject.toml') ? await show('pyproject.toml') : null;

  return assembleCity({
    meta: {
      owner,
      name,
      description: readDescription(sources, pyproject),
      defaultBranch: (await git('symbolic-ref', '--short', 'HEAD')).trim(),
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
