import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseSnapshot } from '../../src/core/snapshot.ts';
import type { CitySnapshot } from '../../src/core/types.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const run = promisify(execFile);
let workspace = '';
let created = 0;

beforeAll(() => { workspace = mkdtempSync(join(tmpdir(), 'repocity-')); });
afterAll(() => { rmSync(workspace, { recursive: true, force: true }); });

interface TestRepo { path: string; git: (...args: string[]) => string; commit: (files: Record<string, string>) => void }

function openRepo(path: string): TestRepo {
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgSign=false'];
  const git = (...args: string[]): string => execFileSync('git', ['-C', path, ...identity, ...args], { encoding: 'utf8', stdio: 'pipe' });
  return {
    path,
    git,
    commit(files) {
      for (const [name, content] of Object.entries(files)) {
        mkdirSync(dirname(join(path, name)), { recursive: true });
        writeFileSync(join(path, name), content);
      }
      git('add', '.');
      git('commit', '-qm', 'Change');
    },
  };
}

function createRepo(files: Record<string, string>): TestRepo {
  created += 1;
  const path = join(workspace, `repo${created}`);
  mkdirSync(path);
  const repo = openRepo(path);
  repo.git('init', '-q', '-b', 'trunk');
  repo.commit(files);
  return repo;
}

async function snapshot({ path }: TestRepo): Promise<CitySnapshot> {
  const output = join(`${path}-out`, 'city.json');
  await run(process.execPath, [join(root, 'node_modules/tsx/dist/cli.mjs'), join(root, 'scripts/snapshot.ts'), path, 'acme/app', output], { cwd: root });
  return parseSnapshot(JSON.parse(readFileSync(output, 'utf8')));
}

const changesOf = (city: CitySnapshot) => Object.fromEntries(city.files.map(({ path, changes }) => [path, changes]));

/** A program that leaves a file behind when something runs it. */
function createTrap(name: string): { program: string; wasRun: () => boolean } {
  const mark = join(workspace, `${name}-ran`);
  const program = join(workspace, `${name}.sh`);
  writeFileSync(program, `#!/bin/sh\ntouch '${mark}'\nexit 1\n`);
  chmodSync(program, 0o755);
  return { program, wasRun: () => existsSync(mark) };
}

describe('snapshot script', { timeout: 30_000 }, () => {
  it('describes the commit, its imports and its history', async () => {
    const repo = createRepo({ 'package.json': '{"description":"An app"}', 'a.ts': 'export const a = 1\n', 'b.ts': '\ufeffimport "./a"\n' });
    repo.commit({ 'a.ts': 'export const a = 2\n' });
    const city = await snapshot(repo);
    expect(city.meta).toMatchObject({
      owner: 'acme', name: 'app', description: 'An app', defaultBranch: 'trunk', stars: null, source: 'snapshot', commitSha: repo.git('rev-parse', 'HEAD').trim(),
    });
    expect(city.edges).toEqual([{ from: 'b.ts', to: 'a.ts' }]);
    expect(changesOf(city)).toEqual({ 'a.ts': 2, 'b.ts': 1, 'package.json': 1 });
    expect(city.coverage).toMatchObject({ commitsSampled: 2, sourceFiles: 2, sourceFilesAnalysed: 2 });
    expect(JSON.parse(readFileSync(join(`${repo.path}-out`, 'index.json'), 'utf8'))).toEqual([
      { file: 'city.json', owner: 'acme', name: 'app', description: 'An app', files: 3 },
    ]);
  });

  it('does not count the oldest commit of a shallow clone, which seems to add every file', async () => {
    const origin = createRepo({ 'a.ts': '1', 'b.ts': '1' });
    origin.commit({ 'a.ts': '2' });
    origin.commit({ 'a.ts': '3' });
    const path = join(workspace, 'shallow');
    execFileSync('git', ['clone', '-q', '--depth', '2', `file://${origin.path}`, path], { stdio: 'pipe' });
    const city = await snapshot(openRepo(path));
    expect(changesOf(city)).toEqual({ 'a.ts': 1, 'b.ts': 0 });
    expect(city.coverage.commitsSampled).toBe(1);
  });

  it('works on a detached HEAD', async () => {
    const repo = createRepo({ 'a.ts': '' });
    repo.git('checkout', '-q', '--detach');
    expect((await snapshot(repo)).meta.defaultBranch).toBe('HEAD');
  });

  it('runs no program that the settings of the clone name', async () => {
    const repo = createRepo({ 'a.ts': 'export const a = 1\n' });
    const commit = repo.git('cat-file', 'commit', 'HEAD').replace('\n\n', '\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n abc\n -----END PGP SIGNATURE-----\n\n');
    const signed = execFileSync('git', ['-C', repo.path, 'hash-object', '-t', 'commit', '-w', '--stdin'], { input: commit, encoding: 'utf8' }).trim();
    repo.git('update-ref', 'refs/heads/trunk', signed);
    const trap = createTrap('config');
    writeFileSync(join(repo.path, '.git/info/attributes'), '* diff=trap\n');
    const settings = {
      'log.showSignature': 'true', 'gpg.program': trap.program, 'core.fsmonitor': trap.program, 'core.pager': trap.program,
      'diff.external': trap.program, 'diff.trap.textconv': trap.program, 'diff.trap.command': trap.program,
    };
    for (const [key, value] of Object.entries(settings)) repo.git('config', key, value);
    const city = await snapshot(repo);
    expect(trap.wasRun()).toBe(false);
    expect(city.coverage.commitsSampled).toBe(1);
  });

  it('does not fetch missing objects from a server that the clone names', async () => {
    const repo = createRepo({ 'a.ts': 'export const a = 1\n' });
    const blob = repo.git('rev-parse', 'HEAD:a.ts').trim();
    rmSync(join(repo.path, '.git/objects', blob.slice(0, 2), blob.slice(2)));
    const trap = createTrap('fetch');
    const settings = {
      'core.repositoryFormatVersion': '1', 'extensions.partialClone': 'origin', 'remote.origin.promisor': 'true',
      'remote.origin.url': `ext::${trap.program}`, 'protocol.ext.allow': 'always',
    };
    for (const [key, value] of Object.entries(settings)) repo.git('config', key, value);
    await expect(snapshot(repo)).rejects.toThrow('missing file contents');
    expect(trap.wasRun()).toBe(false);
  });

  it('keeps file names from forging commits', async () => {
    const repo = createRepo({ 'a.ts': '1' });
    repo.commit({ 'p\u0001q\u0002a.ts': 'x', '\nfirst.ts': 'x' });
    const city = await snapshot(repo);
    expect(city.coverage.commitsSampled).toBe(2);
    expect(changesOf(city)).toEqual({ 'a.ts': 1 });
    expect(city.coverage.filesOmitted).toBe(2);
  });

  // macOS refuses to create such names.
  it.skipIf(process.platform === 'darwin')('leaves out names that are not UTF-8 instead of merging them', async () => {
    const repo = createRepo({ 'a.ts': '' });
    for (const byte of [0xfe, 0xff]) writeFileSync(Buffer.concat([Buffer.from(join(repo.path, 'f')), Buffer.from([byte]), Buffer.from('.ts')]), 'x');
    repo.git('add', '.');
    repo.git('commit', '-qm', 'Bytes');
    const city = await snapshot(repo);
    expect(city.files.map(({ path }) => path)).toEqual(['a.ts']);
    expect(city.coverage.filesOmitted).toBe(2);
  });

  it('reads the description from pyproject.toml unless the file is oversized', async () => {
    const small = createRepo({ 'pyproject.toml': '[project]\ndescription = "A library"\n' });
    expect((await snapshot(small)).meta.description).toBe('A library');
    const large = createRepo({ 'pyproject.toml': `[project]\ndescription = "A library"\n${'#'.repeat(300_001)}` });
    expect((await snapshot(large)).meta.description).toBeNull();
  });
});
