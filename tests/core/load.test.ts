import { describe, expect, it, vi } from 'vitest';
import { GitHubServerError } from '../../src/core/github/client.ts';
import { loadPullRequest, loadRepository, type LoadOptions } from '../../src/core/github/load.ts';
import { RepoCityError, type LoadProgress } from '../../src/core/types.ts';
import { SHA } from './helpers.ts';

const TOKEN = 'ghp_secretSECRET123';
const REF = { owner: 'acme', name: 'app' };
const REPO = '/repos/acme/app';
const TREE = `${REPO}/git/trees/${SHA}`;
const commitSha = (index: number): string => index.toString(16).padStart(40, '0');

type Handler = (url: URL, init: RequestInit | undefined) => Response | Promise<Response>;
/** Handlers or JSON bodies, by path, by path with ":sha" for its last segment, or by host. */
type Routes = Record<string, unknown>;
interface Call { url: URL; headers: Headers }

const json = (body: unknown, init?: ResponseInit): Response => new Response(JSON.stringify(body), init);
const blob = (path: string, size = 20, mode = '100644') => ({ path, mode, type: 'blob', size, sha: SHA });
const isApi = ({ url }: Call): boolean => url.host === 'api.github.com';
const isCommitDetail = ({ url }: Call): boolean => url.pathname.includes('/commits/');

const SOURCES: Record<string, string> = {
  'src/main.ts': 'import { a } from "./a"\nexport const main = a',
  'src/a.ts': 'export const a = 1\n',
  'docs/caf%C3%A9%20%231%3F.ts': 'import "../src/a"',
};

const REPOSITORY = { name: 'app', owner: { login: 'acme' }, default_branch: 'main', description: 'An app', private: false };
const DEFAULT_ROUTES: Routes = {
  [REPO]: REPOSITORY,
  [`${REPO}/commits`]: [
    { sha: SHA, parents: [{}] }, { sha: commitSha(1), parents: [{}, {}] },
    ...Array.from({ length: 50 }, (_, index) => ({ sha: commitSha(index + 2), parents: [{}] })),
  ],
  [TREE]: {
    truncated: false,
    tree: [
      blob('src/main.ts'), blob('src/a.ts'), blob('docs/café #1?.ts'), blob('README.md'), blob('empty.py', 0),
      blob('link.ts', 5, '120000'), { path: 'module', mode: '160000', type: 'commit', sha: SHA }, { path: 'src', mode: '040000', type: 'tree', sha: SHA },
    ],
  },
  [`${REPO}/commits/:sha`]: { files: [{ filename: 'src/a.ts' }] },
};

function mockGitHub(overrides: Routes = {}): { calls: Call[]; fetch: typeof globalThis.fetch } {
  const calls: Call[] = [];
  const routes = { ...DEFAULT_ROUTES, ...overrides };
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push({ url, headers: new Headers(init?.headers) });
    init?.signal?.throwIfAborted();
    const route = routes[url.pathname] ?? routes[url.pathname.replace(/[0-9a-f]{40}$/, ':sha')] ?? routes[url.host];
    if (typeof route === 'function') return (route as Handler)(url, init);
    if (route !== undefined) return json(route);
    const source = SOURCES[url.pathname.replace(`/acme/app/${SHA}/`, '')];
    return source === undefined ? json({ message: 'Not Found' }, { status: 404 }) : new Response(source);
  };
  return { calls, fetch };
}

async function failure(run: Promise<unknown>): Promise<RepoCityError> {
  const error: unknown = await run.then(() => null, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(RepoCityError);
  return error as RepoCityError;
}

function load(overrides: Routes = {}, options: LoadOptions = {}) {
  const github = mockGitHub(overrides);
  return { calls: github.calls, result: loadRepository(REF, { fetch: github.fetch, ...options }) };
}

describe('loadRepository', () => {
  it('builds a city pinned to the head commit', async () => {
    const progress: LoadProgress[] = [];
    const { calls, result } = load({}, { onProgress: (update) => progress.push(update) });
    const city = await result;

    expect(city.meta).toMatchObject({ ...REF, commitSha: SHA, description: 'An app', defaultBranch: 'main', source: 'live' });
    expect(city.files.map(({ path }) => path)).toEqual(['README.md', 'docs/café #1?.ts', 'empty.py', 'src/a.ts', 'src/main.ts']);
    expect(city.edges).toEqual([{ from: 'docs/café #1?.ts', to: 'src/a.ts' }, { from: 'src/main.ts', to: 'src/a.ts' }]);
    expect(city.files.find(({ path }) => path === 'src/a.ts')).toMatchObject({ changes: 8, lines: 1, exports: ['a'], language: 'TypeScript' });
    expect(city.coverage).toEqual({ treeTruncated: false, filesOmitted: 0, sourceFiles: 4, sourceFilesAnalysed: 4, commitsSampled: 8 });

    expect(calls.filter(isApi)).toHaveLength(11);
    expect(calls.some(({ url }) => url.pathname.endsWith(commitSha(1))), 'merge commits are skipped').toBe(false);
    expect(calls.filter((call) => !isApi(call)).every(({ url }) => url.href.startsWith(`https://raw.githubusercontent.com/acme/app/${SHA}/`))).toBe(true);
    expect([...new Set(progress.map(({ stage }) => stage))]).toEqual(['repository', 'tree', 'history', 'sources', 'graph']);
    expect(progress.at(-1)).toEqual({ stage: 'graph', done: 1, total: 1 });
  });

  // Installation tokens, including the one in GitHub Actions, are a prefix and a JWT.
  const installationToken = `ghs_12345_${'a'.repeat(200)}.${'b_'.repeat(100)}.`.padEnd(520, 'c');
  it.each([['a classic token', TOKEN], ['a 520-character installation token', installationToken]])(
    'sends %s to the API only, and never in a URL',
    async (_label, token) => {
      const { calls, result } = load({}, { token });
      expect((await result).coverage.commitsSampled).toBe(30);
      for (const { url, headers } of calls) {
        expect(url.href).not.toContain(token);
        expect(headers.get('authorization')).toBe(url.origin === 'https://api.github.com' ? `Bearer ${token}` : null);
      }
      expect(calls.some((call) => !isApi(call))).toBe(true);
    },
  );

  it.each([['a line break', '\n'], ['a space', ' '], ['a non-ASCII letter', 'é']])('rejects a token with %s inside, without repeating it', async (_label, character) => {
    const { calls, result } = load({}, { token: `${TOKEN}${character}${TOKEN}` });
    const error = await failure(result);
    expect(error.code).toBe('unauthorized');
    expect(`${error.stack ?? ''}${JSON.stringify(error)}`).not.toContain(TOKEN);
    expect(calls).toHaveLength(0);
  });

  it.each<[string, Handler]>([
    ['a runtime error that quotes headers', (_url, init) => { throw new TypeError(`bad header ${new Headers(init?.headers).get('authorization') ?? ''}`); }],
    ['a response that echoes it', () => json({ message: `Bad credentials ${TOKEN}` }, { status: 401 })],
  ])('keeps the token out of %s', async (_label, handler) => {
    const error = await failure(load({ [REPO]: handler }, { token: TOKEN }).result);
    expect(`${error.stack ?? ''}${JSON.stringify(error)}${String(error.cause)}`).not.toContain(TOKEN);
  });

  it.each<[string, string, () => Response]>([
    ['a rejected token', 'unauthorized', () => json({}, { status: 401 })],
    ['a forbidden repository', 'unauthorized', () => json({ message: 'Must have admin rights' }, { status: 403 })],
    ['a missing repository', 'not-found', () => json({}, { status: 404 })],
    ['a server error', 'network', () => new Response('<html>', { status: 502 })],
    ['too many requests', 'rate-limited', () => json({}, { status: 429 })],
    ['a secondary limit', 'rate-limited', () => json({ message: 'You have exceeded a secondary rate limit.' }, { status: 403 })],
    ['malformed JSON', 'bad-response', () => new Response('{"name":')],
    ['an unexpected shape', 'bad-response', () => json({ name: 'app' })],
    ['a hostile name', 'bad-response', () => json({ ...REPOSITORY, name: '../x' })],
    ['a private repository', 'unauthorized', () => json({ ...REPOSITORY, private: true })],
  ])('reports %s as %s', async (_label, code, respond) => {
    expect((await failure(load({ [REPO]: respond }).result)).code).toBe(code);
  });

  it('tells a GitHub outage from an unreachable GitHub', async () => {
    expect(await failure(load({ [REPO]: () => json({}, { status: 503 }) }).result)).toBeInstanceOf(GitHubServerError);
    expect(await failure(load({ [REPO]: () => { throw new TypeError('offline'); } }).result)).not.toBeInstanceOf(GitHubServerError);
  });

  it('says when the limit resets', async () => {
    const headers = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1900000000' };
    const reset = await failure(load({ [REPO]: () => json({}, { status: 403, headers }) }).result);
    expect(reset).toMatchObject({ code: 'rate-limited', retryAt: new Date(1_900_000_000_000) });

    const expected = Date.now() + 60_000;
    const retry = await failure(load({ [REPO]: () => json({}, { status: 429, headers: { 'retry-after': '60' } }) }).result);
    expect(Math.abs((retry.retryAt?.getTime() ?? 0) - expected)).toBeLessThan(5_000);
  });

  it('recognises empty repositories', async () => {
    const noCommits = () => json({ message: 'Git Repository is empty.' }, { status: 409 });
    expect((await failure(load({ [`${REPO}/commits`]: noCommits }).result)).code).toBe('empty-repository');
    expect((await failure(load({ [TREE]: { tree: [] } }).result)).code).toBe('empty-repository');
  });

  it('continues with the history it has when commit details are rate limited', async () => {
    // A token asks for 30, more than are fetched at once.
    let served = 0;
    const { calls, result } = load({
      [`${REPO}/commits/:sha`]: () => {
        served += 1;
        return served <= 3 ? json({ files: [{ filename: 'src/a.ts' }] }) : json({}, { status: 403, headers: { 'x-ratelimit-remaining': '0' } });
      },
    }, { token: TOKEN });
    const city = await result;
    expect(city.coverage.commitsSampled).toBe(3);
    expect(city.files.find(({ path }) => path === 'src/a.ts')?.changes).toBe(3);
    expect(city.edges).toHaveLength(2);
    expect(calls.filter(isCommitDetail).length).toBeLessThan(30);
  });

  it('leaves most of a small quota for the next repositories', async () => {
    const { calls, result } = load({ [TREE]: () => json(DEFAULT_ROUTES[TREE], { headers: { 'x-ratelimit-remaining': '14' } }) });
    expect((await result).coverage.commitsSampled).toBe(2);
    expect(calls.filter(isCommitDetail)).toHaveLength(2);
  });

  it('returns a city without imports when no source can be read', async () => {
    const city = await load({ 'raw.githubusercontent.com': () => new Response('', { status: 500 }) }).result;
    expect(city.edges).toEqual([]);
    // Only the empty file is known without a request.
    expect(city.coverage).toMatchObject({ sourceFiles: 4, sourceFilesAnalysed: 1 });
    expect(city.files.find(({ path }) => path === 'src/a.ts')?.lines).toBeNull();
  });

  it('reads the first import of a file that starts with a byte order mark', async () => {
    const city = await load({ [`/acme/app/${SHA}/src/main.ts`]: () => new Response('\ufeffimport "./a"') }).result;
    expect(city.edges).toContainEqual({ from: 'src/main.ts', to: 'src/a.ts' });
  });

  it('skips oversized and binary sources, whatever the tree says about size', async () => {
    const city = await load({
      [`/acme/app/${SHA}/src/a.ts`]: () => new Response('x'.repeat(300_001)),
      [`/acme/app/${SHA}/src/main.ts`]: () => new Response('import "./a"\0'),
    }).result;
    expect(city.files.filter(({ lines }) => lines === null).map(({ path }) => path)).toEqual(['README.md', 'src/a.ts', 'src/main.ts']);
  });

  it('uses the new name of a renamed repository', async () => {
    const { calls, fetch } = mockGitHub({ '/repos/acme/old': REPOSITORY });
    const city = await loadRepository({ owner: 'acme', name: 'old' }, { fetch });
    expect(city.meta.name).toBe('app');
    expect(calls.slice(1).some(({ url }) => url.pathname.includes('/old'))).toBe(false);
  });

  it('drops hostile paths from the tree and counts them as omitted', async () => {
    const tree = [blob('../../etc/passwd'), blob('a//b.ts'), blob('ok.ts'), blob('__proto__/x.ts'), null, 7];
    const city = await load({ [TREE]: { truncated: true, tree } }).result;
    expect(city.files.map(({ path }) => path)).toEqual(['__proto__/x.ts', 'ok.ts']);
    expect(city.coverage).toMatchObject({ filesOmitted: 2, treeTruncated: true });
  });

  it('limits how many files are read, and how many at once', async () => {
    let active = 0;
    let peak = 0;
    const { calls, result } = load({
      [TREE]: { tree: Array.from({ length: 600 }, (_, index) => blob(`src/f${index}.ts`)) },
      'raw.githubusercontent.com': async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => { setTimeout(resolve, 0); });
        active -= 1;
        return new Response('export {}');
      },
    });
    const city = await result;
    expect(calls.filter((call) => !isApi(call))).toHaveLength(400);
    expect(peak).toBe(8);
    expect(city.coverage).toMatchObject({ sourceFiles: 600, sourceFilesAnalysed: 400 });
  });

  it('stops when aborted, before and during the load', async () => {
    const early = load({}, { signal: AbortSignal.abort() });
    expect((await failure(early.result)).code).toBe('aborted');
    expect(early.calls).toHaveLength(0);

    const controller = new AbortController();
    const late = load({ [TREE]: () => { controller.abort(); return json(DEFAULT_ROUTES[TREE]); } }, { signal: controller.signal });
    expect((await failure(late.result)).code).toBe('aborted');
    expect(late.calls.some((call) => !isApi(call))).toBe(false);
  });

  it('skips history when asked, and says that no commit was sampled', async () => {
    const { calls, result } = load({}, { history: false });
    const city = await result;
    expect(calls.filter(isApi)).toHaveLength(3);
    expect(city.meta.commitSha).toBe(SHA);
    expect(city.coverage.commitsSampled).toBe(0);
    expect(city.files.every(({ changes }) => changes === 0)).toBe(true);
    expect(city.edges).toHaveLength(2);
  });

  it('gives up on a request that takes too long', async () => {
    const timer = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timer.signal);
    try {
      const hangs: Handler = (_url, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => { reject(new Error('aborted')); });
        timer.abort();
      });
      const error = await failure(load({ [REPO]: hangs }).result);
      expect(error).toMatchObject({ code: 'network', message: 'GitHub took too long to answer.' });
      expect(timeout.mock.calls[0]?.[0]).toBeLessThanOrEqual(60_000);
    } finally {
      timeout.mockRestore();
    }
  });

  it('stops reading a JSON response at 40 MB', async () => {
    let megabytes = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        megabytes += 1;
        if (megabytes > 60) controller.close();
        else controller.enqueue(new Uint8Array(1_000_000).fill(32));
      },
    });
    expect((await failure(load({ [REPO]: () => new Response(endless) }).result)).code).toBe('bad-response');
    expect(megabytes).toBeLessThan(45);
  });

  it('asks for at most 20 MB of source', async () => {
    const tree = Array.from({ length: 100 }, (_, index) => blob(`src/f${index}.ts`, 290_000));
    const { calls, result } = load({ [TREE]: { tree } });
    expect((await result).coverage.sourceFiles).toBe(100);
    expect(calls.filter((call) => !isApi(call))).toHaveLength(Math.floor(20_000_000 / 290_000));
  });

  it('reads at most 200,000 tree entries and reports the rest as truncated', async () => {
    const tree = [...Array.from({ length: 200_000 }, () => blob('README.md')), blob('late.md')];
    const city = await load({ [TREE]: { truncated: false, tree } }).result;
    expect(city.files.map(({ path }) => path)).toEqual(['README.md']);
    expect(city.coverage.treeTruncated).toBe(true);
  });

  it('leaves out paths it could not ask for or draw', async () => {
    const paths = ['\ud800.ts', 'a\tb.ts', `${'d/'.repeat(64)}x.ts`, 'ok.ts'];
    const city = await load({ [TREE]: { tree: paths.map((path) => blob(path)) } }).result;
    expect(city.files.map(({ path }) => path)).toEqual(['ok.ts']);
    expect(city.coverage.filesOmitted).toBe(3);
  });

  it('rejects an invalid name without a request', async () => {
    const { calls, fetch } = mockGitHub();
    expect((await failure(loadRepository({ owner: 'acme', name: '..' }, { fetch }))).code).toBe('invalid-input');
    expect(calls).toHaveLength(0);
  });
});

describe('loadPullRequest', () => {
  const PULL = `${REPO}/pulls/7`;
  const pull = { number: 7, title: 'Fix <b>it</b>', body: null, user: { login: 'sam' }, draft: true, changed_files: 2 };
  const file = (filename: string, fields: object = {}) => ({ filename, status: 'modified', additions: 1, deletions: 2, ...fields });
  const loadPull = (overrides: Routes) => {
    const { calls, fetch } = mockGitHub(overrides);
    return { calls, result: loadPullRequest(REF, 7, { fetch }) };
  };

  it('returns the pull request and its files', async () => {
    const { result } = loadPull({ [PULL]: pull, [`${PULL}/files`]: [file('a.ts', { status: 'copied' }), file('b.ts', { status: 'added' })] });
    expect(await result).toEqual({
      number: 7, title: 'Fix <b>it</b>', body: '', author: 'sam', draft: true, filesTruncated: false,
      files: [{ path: 'a.ts', status: 'other', additions: 1, deletions: 2 }, { path: 'b.ts', status: 'added', additions: 1, deletions: 2 }],
    });
  });

  it('keeps the old path of a renamed file, and only of a renamed file', async () => {
    const files = [
      file('new.ts', { status: 'renamed', previous_filename: 'old\t.ts' }), file('bare.ts', { status: 'renamed' }),
      file('copy.ts', { status: 'copied', previous_filename: 'old.ts' }),
    ];
    const result = await loadPull({ [PULL]: { ...pull, changed_files: 3 }, [`${PULL}/files`]: files }).result;
    expect(result.files.map(({ previousPath }) => previousPath)).toEqual(['old\t.ts', undefined, undefined]);
    expect(result.files.filter((changed) => 'previousPath' in changed)).toHaveLength(1);
  });

  it('never hides a listed file, whatever its name', async () => {
    const long = 'x'.repeat(5000);
    const names = ['.github/workflows/de\x7fploy.yml', 'src/lo\tgin.ts', `${'d/'.repeat(80)}deep.ts`, '\ud800.ts', '../up.ts', `${long}1`, `${long}2`];
    const { files, filesTruncated } = await loadPull({
      [PULL]: { ...pull, changed_files: names.length },
      [`${PULL}/files`]: names.map((name) => file(name, { additions: name.startsWith('src') ? null : 1 })),
    }).result;
    expect(files.slice(0, 3).map(({ path }) => path)).toEqual(names.slice(0, 3));
    expect(files).toHaveLength(names.length);
    expect(filesTruncated).toBe(false);
    expect(files.at(-1)?.path).toMatch(/^x+\u2026 \(shortened\)$/);
    expect(() => files.map(({ path }) => encodeURIComponent(path))).not.toThrow();
  });

  it('refuses a list with an entry it cannot name', async () => {
    const { result } = loadPull({ [PULL]: pull, [`${PULL}/files`]: [file('a.ts'), { status: 'modified' }] });
    expect((await failure(result)).code).toBe('bad-response');
  });

  it('stops at 1,000 files and says so', async () => {
    const { calls, result } = loadPull({
      [PULL]: { ...pull, changed_files: 1250 },
      [`${PULL}/files`]: (url: URL) => json(Array.from({ length: 100 }, (_, index) => file(`p${url.searchParams.get('page') ?? ''}/${index}.ts`))),
    });
    const { files, filesTruncated } = await result;
    expect(files).toHaveLength(1000);
    expect(filesTruncated).toBe(true);
    expect(calls).toHaveLength(11);
  });

  it('keeps the first page when a later one is rate limited', async () => {
    const { files, filesTruncated } = await loadPull({
      [PULL]: { ...pull, changed_files: 150 },
      [`${PULL}/files`]: (url: URL) => (url.searchParams.get('page') === '1'
        ? json(Array.from({ length: 100 }, (_, index) => file(`${index}.ts`)))
        : json({}, { status: 429 })),
    }).result;
    expect(files).toHaveLength(100);
    expect(filesTruncated).toBe(true);
  });

  it('names a deleted author ghost, and rejects bad numbers and shapes', async () => {
    expect((await loadPull({ [PULL]: { ...pull, user: null }, [`${PULL}/files`]: [] }).result).author).toBe('ghost');
    expect((await failure(loadPull({ [PULL]: { ...pull, number: 8 } }).result)).code).toBe('bad-response');
    expect((await failure(loadPull({}).result)).code).toBe('not-found');
    expect((await failure(loadPullRequest(REF, 1.5, { fetch: mockGitHub().fetch }))).code).toBe('invalid-input');
  });
});
