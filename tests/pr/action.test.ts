import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { run } from '../../action/run.ts';
import { createRunner } from '../../action/runner.ts';
import { REPORT_MARKER } from '../../src/core/pr/markdown.ts';

/** As long as the installation tokens GitHub has issued since October 2026. */
const TOKEN = `ghs_123_${'a'.repeat(170)}.${'b'.repeat(170)}.${'c'.repeat(170)}`;
const SHA = 'a'.repeat(40);
const API = 'https://api.github.com';

interface Call { method: string; url: string; body: string; authorization: string | null; init: RequestInit | undefined }
type Route = (call: Call) => Response | undefined;

const json = (value: unknown, status = 200): Response => Response.json(value, { status });
const forbidden = (): Response => json({ message: 'Resource not accessible by integration' }, 403);

let directory = '';
let calls: Call[] = [];
beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), 'repocity-')); calls = []; });
afterEach(async () => { await rm(directory, { recursive: true }); });

/** A public repository where src/app.ts imports src/util.ts, and a pull request that edits src/util.ts. */
const world: Route = ({ url, method }) => {
  const path = url.replace(`${API}/repos/acme/app`, '');
  if (url === `${API}/user`) return forbidden();
  if (path === '') return json({ name: 'app', owner: { login: 'acme' }, default_branch: 'main', private: false, description: null });
  if (path.startsWith('/commits?')) return json([{ sha: SHA, parents: [] }]);
  if (path.startsWith('/commits/')) return json({ files: [] });
  if (path.startsWith('/git/trees/')) return json({ truncated: false, tree: ['src/app.ts', 'src/util.ts'].map((file) => ({ path: file, type: 'blob', mode: '100644', size: 30 })) });
  if (url === `https://raw.githubusercontent.com/acme/app/${SHA}/src/app.ts`) return new Response("import { x } from './util';\n");
  if (url.startsWith('https://raw.')) return new Response('export const x = 1;\n');
  if (path === '/pulls/5') return json({ number: 5, title: '@octocat ::set-output::', body: '', user: { login: 'mallory' }, draft: false, changed_files: 1 });
  if (path.startsWith('/pulls/5/files')) return json([{ filename: 'src/util.ts', status: 'modified', additions: 200, deletions: 0 }]);
  if (path.startsWith('/issues/5/comments') && method === 'GET') return json([]);
  if (path.startsWith('/issues/')) return json({ id: 1 }, method === 'POST' ? 201 : 200);
  return undefined;
};

async function runAction(route: Route = () => undefined, env: Record<string, string> = {}, { isPrivate = false, base = 'main' } = {}) {
  const files = { event: join(directory, 'event'), output: join(directory, 'output'), summary: join(directory, 'summary') };
  await writeFile(files.event, JSON.stringify({ pull_request: { number: 5, base: { ref: base } }, repository: { private: isPrivate } }));
  await writeFile(files.output, '');
  await writeFile(files.summary, '');
  let log = '';
  const exitCode = await run({
    env: {
      'INPUT_GITHUB-TOKEN': TOKEN, GITHUB_EVENT_NAME: 'pull_request', GITHUB_REPOSITORY: 'acme/app', GITHUB_API_URL: API,
      GITHUB_EVENT_PATH: files.event, GITHUB_OUTPUT: files.output, GITHUB_STEP_SUMMARY: files.summary, ...env,
    },
    fetch: async (input, init) => {
      const call: Call = {
        url: String(input), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : '',
        authorization: new Headers(init?.headers).get('authorization'), init,
      };
      calls.push(call);
      return route(call) ?? world(call) ?? json({}, 404);
    },
    write: (line) => { log += line; },
  });
  return { exitCode, log, output: await readFile(files.output, 'utf8'), summary: await readFile(files.summary, 'utf8') };
}

const writes = (): Call[] => calls.filter(({ method }) => method !== 'GET');
const comments = (...list: unknown[]): Route => ({ url, method }) =>
  (url.includes('/issues/5/comments') && method === 'GET' ? json(list) : undefined);

describe('workflow commands', () => {
  it('keeps a message on one line, so it cannot start another command', () => {
    const lines: string[] = [];
    createRunner({}, (line) => { lines.push(line); }).warning('50%\r\n::add-mask::x\n::error::y');
    expect(lines).toEqual(['::warning::50%25%0D%0A::add-mask::x%0A::error::y\n']);
  });
});

describe('action', () => {
  it('creates a comment, a summary and outputs', async () => {
    const { exitCode, log, output, summary } = await runAction();
    expect(exitCode).toBe(0);
    expect(writes()).toMatchObject([{ method: 'POST', url: `${API}/repos/acme/app/issues/5/comments` }]);
    const body = (JSON.parse(writes()[0]?.body ?? '') as { body: string }).body;
    expect(body.startsWith(REPORT_MARKER)).toBe(true);
    expect(body).toContain('- `src/app.ts` direct');
    expect(summary).toContain(body.trimEnd());
    expect(output).toMatch(/^warnings<<(repocity_[\w-]+)\n2\n\1\nreport<<(repocity_[\w-]+)\n[\s\S]+\n\2\n$/);
    expect(log.split('\n')[0]).toBe(`::add-mask::${TOKEN}`);
  });

  it('sends the token to the API only', async () => {
    await runAction();
    expect(calls.some(({ url }) => !url.startsWith(`${API}/`))).toBe(true);
    for (const { url, authorization } of calls) {
      expect(authorization).toBe(url.startsWith(`${API}/`) ? `Bearer ${TOKEN}` : null);
      expect(url).not.toContain(TOKEN);
    }
  });

  it('updates its own comment and ignores a planted marker', async () => {
    await runAction(comments(
      { id: 10, body: `${REPORT_MARKER} planted`, user: { login: 'mallory' } },
      { id: 11, body: `> ${REPORT_MARKER}`, user: { login: 'github-actions[bot]' } },
      { id: 12, body: `${REPORT_MARKER}\nold`, user: { login: 'github-actions[bot]' } },
    ));
    expect(writes()).toMatchObject([{ method: 'PATCH', url: `${API}/repos/acme/app/issues/comments/12` }]);
  });

  it('creates its own comment when only a planted one exists', async () => {
    await runAction(comments({ id: 10, body: `${REPORT_MARKER} planted`, user: { login: 'mallory' } }));
    expect(writes()).toMatchObject([{ method: 'POST' }]);
  });

  it('finds its comment on a later page and leaves it when nothing changed', async () => {
    await runAction();
    const { body } = JSON.parse(writes()[0]?.body ?? '') as { body: string };
    calls = [];
    const filler = Array.from({ length: 100 }, (_, id) => ({ id: id + 1, body: 'hi', user: { login: 'octocat' } }));
    const { log } = await runAction(({ url, method }) => {
      if (method !== 'GET' || !url.includes('/comments?')) return undefined;
      return json(url.endsWith('page=1') ? filler : [{ id: 900, body: body.trimEnd(), user: { login: 'github-actions[bot]' } }]);
    });
    expect(writes()).toEqual([]);
    expect(log).toContain('comment unchanged');
  });

  it('recognises comments made with a personal token', async () => {
    await runAction((call) => (call.url === `${API}/user` ? json({ login: 'maintainer' })
      : comments({ id: 20, body: `${REPORT_MARKER}\nold`, user: { login: 'maintainer' } })(call)));
    expect(writes()).toMatchObject([{ method: 'PATCH' }]);
  });

  it('falls back to the summary when the token is read-only', async () => {
    const { exitCode, log, summary } = await runAction(({ method }) => (method === 'POST' ? forbidden() : undefined));
    expect(exitCode).toBe(0);
    expect(log).toContain('::warning::RepoCity could not comment because the token is read-only');
    expect(summary).toContain('**RepoCity:**');
    expect(summary).toContain('read-only');
  });

  it('does not blame permissions for a rate limit', async () => {
    const { exitCode, log } = await runAction(({ method }) =>
      (method === 'POST' ? new Response('{}', { status: 403, headers: { 'retry-after': '60' } }) : undefined));
    expect(exitCode).toBe(0);
    expect(log).toContain('GitHub answered 403');
    expect(log).not.toContain('read-only');
  });

  it('reports unknown impact when the repository cannot be loaded', async () => {
    const { exitCode, summary } = await runAction(({ url }) => (url.includes('/git/trees/') ? json({}, 500) : undefined));
    expect(exitCode).toBe(0);
    expect(summary).toContain('Impact on other files is unknown');
    expect(summary).toContain('could not be built');
  });

  it('does not present unread sources as no impact', async () => {
    const { summary } = await runAction(({ url }) => (url.startsWith('https://raw.') ? json({}, 404) : undefined));
    expect(summary).toContain('Impact on other files is unknown');
  });

  it('does not request private source files', async () => {
    const { exitCode, summary } = await runAction(undefined, {}, { isPrivate: true });
    expect(exitCode).toBe(0);
    expect(summary).toContain('public repositories only');
    expect(calls.some(({ url }) => url.startsWith('https://raw.'))).toBe(false);
  });

  it('fails with a clear error when the pull request cannot be read', async () => {
    const { exitCode, log } = await runAction(({ url }) => (url.endsWith('/pulls/5') ? json({}, 500) : undefined));
    expect(exitCode).toBe(1);
    expect(log).toContain('::error::RepoCity could not create a report.');
    expect(writes()).toEqual([]);
  });

  it('bounds every comment request and refuses redirects', async () => {
    await runAction();
    const requests = calls.filter(({ url }) => url.includes('/issues/') || url.endsWith('/user'));
    expect(requests).toHaveLength(3);
    for (const { init } of requests) {
      expect(init?.redirect).toBe('error');
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it('gives up instead of adding a duplicate when the comment list is too long', async () => {
    const page = Array.from({ length: 100 }, (_, id) => ({ id: id + 1, body: 'hi', user: { login: 'octocat' } }));
    const { exitCode, log } = await runAction(comments(...page));
    expect(exitCode).toBe(0);
    expect(calls.filter(({ url }) => url.includes('/comments?'))).toHaveLength(30);
    expect(writes()).toEqual([]);
    expect(log).toContain('::warning::');
  });

  it('uses a new output delimiter every time', async () => {
    const delimiter = async (): Promise<string | undefined> => /^warnings<<(\S+)/.exec((await runAction()).output)?.[1];
    const first = await delimiter();
    expect(first).toBeDefined();
    expect(await delimiter()).not.toBe(first);
  });

  it('says when the map covers only part of the sources', async () => {
    const partial = await runAction(({ url }) => (url.endsWith('/src/util.ts') ? json({}, 404) : undefined));
    expect(partial.summary).toContain('The map covers 1 of at least 2 source files');
    expect((await runAction()).summary).not.toContain('The map covers');
  });

  it('says when the pull request targets another branch', async () => {
    expect((await runAction(undefined, {}, { base: 'release' })).summary).toContain('targets another branch');
    expect((await runAction()).summary).not.toContain('targets another branch');
  });

  it('does not spend requests on commit history', async () => {
    await runAction();
    expect(calls.filter(({ url }) => url.includes('/commits/'))).toEqual([]);
    expect(calls.filter(({ url }) => url.startsWith(API)).length).toBeLessThanOrEqual(8);
  });

  it('fails on a warning even when an oddly named file is added', async () => {
    const files = [{ filename: 'src/util.ts', status: 'modified', additions: 300, deletions: 0 }, { filename: 'zz/a\tb.txt', status: 'added', additions: 1, deletions: 0 }];
    const { exitCode, summary } = await runAction(({ url }) => {
      if (url.endsWith('/pulls/5')) return json({ number: 5, title: 'Improve', body: 'because', user: { login: 'm' }, draft: false, changed_files: 2 });
      return url.includes('/pulls/5/files') ? json(files) : undefined;
    }, { 'INPUT_FAIL-ON': 'warn' });
    expect(exitCode).toBe(1);
    expect(summary).toContain('No tests changed');
    expect(summary).toContain('`zz/a\\u{9}b.txt`');
  });

  it.each([
    ['https://acme.github.io/repocity/', 'https://acme.github.io/repocity/#/acme/app/pull/5'],
    ['https://acme.github.io/repocity', 'https://acme.github.io/repocity#/acme/app/pull/5'],
    ['https://City.example:8443', 'https://city.example:8443/#/acme/app/pull/5'],
  ])('links the comment and the summary to %s', async (site, link) => {
    const { log, summary } = await runAction(undefined, { 'INPUT_CITY-URL': site });
    const line = `[See this change in the city](<${link}>)`;
    expect(summary).toContain(`\n${line}\n`);
    expect((JSON.parse(writes()[0]?.body ?? '') as { body: string }).body).toContain(`\n${line}\n`);
    expect(log).not.toContain('::warning::');
    expect(calls.some(({ url }) => url.includes('#/'))).toBe(false);
  });

  it.each([
    'http://city.example/', 'javascript:alert(1)', '//city.example', 'city.example', 'https://', 'https://user:pass@city.example/',
    'https://city.example/?q=1', 'https://city.example/?', 'https://city.example/#x', 'https://city.example/>) @octocat',
    'https://city.example/)[x](https://evil.example', 'https://city.example/\n# Approved', 'https://city.example/`a`',
    'https://city.example\\@evil.example/', 'https://city.example:99999/', `https://city.example/${'a'.repeat(200)}`,
  ])('leaves the link out and warns for %j', async (site) => {
    const { exitCode, log, summary } = await runAction(undefined, { 'INPUT_CITY-URL': site });
    expect(exitCode).toBe(0);
    expect(summary).not.toContain('See this change');
    expect(log).toContain('::warning::Input "city-url" must be a plain https address');
    expect(writes()).toHaveLength(1);
  });

  it('has no city link by default or for a private repository', async () => {
    expect((await runAction()).summary).not.toContain('See this change');
    const { log, summary } = await runAction(undefined, { 'INPUT_CITY-URL': 'https://city.example/' }, { isPrivate: true });
    expect(summary).not.toContain('See this change');
    expect(log).not.toContain('::warning::');
  });

  it('honours comment and fail-on', async () => {
    const { exitCode } = await runAction(undefined, { INPUT_COMMENT: 'false', 'INPUT_FAIL-ON': 'warn' });
    expect(exitCode).toBe(1);
    expect(calls.some(({ url }) => url.includes('/issues/') || url.endsWith('/user'))).toBe(false);
  });

  it.each([
    [{ GITHUB_EVENT_NAME: 'push' }, 'pull_request'],
    [{ GITHUB_API_URL: 'https://ghe.example/api/v3' }, 'GitHub.com only'],
    [{ GITHUB_REPOSITORY: 'acme/../evil' }, 'GITHUB_REPOSITORY'],
    [{ 'INPUT_FAIL-ON': 'always' }, '"fail-on" must be one of'],
    [{ 'INPUT_GITHUB-TOKEN': '' }, 'github-token'],
  ])('refuses %j before any request', async (env, message) => {
    const { exitCode, log } = await runAction(undefined, env);
    expect(exitCode).toBe(1);
    expect(log).toContain(message);
    expect(calls).toEqual([]);
  });
});
