import type { Page, Request, Route } from '@playwright/test';

export const SHA = 'a'.repeat(40);

interface MockFile { path: string; content: string }
interface MockPullFile { filename: string; status: string; additions: number; deletions: number; previous_filename?: string }
export interface MockGitHub {
  owner: string;
  name: string;
  files: readonly MockFile[];
  pull?: { number: number; title: string; body: string; files: readonly MockPullFile[] };
  /** Answers every API request with this instead. */
  failure?: { status: number; headers?: Record<string, string>; body?: unknown };
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*' };

/** Stands in for api.github.com and raw.githubusercontent.com. Returns every request it saw. */
export async function mockGitHub(page: Page, repo: MockGitHub): Promise<Request[]> {
  const requests: Request[] = [];
  const { owner, name, files, pull } = repo;
  const api = `/repos/${owner}/${name}`;
  const commit = { sha: SHA, parents: [{ sha: 'b'.repeat(40) }] };
  const answers = new Map<string, unknown>([
    [api, { name, owner: { login: owner }, description: 'A repository made up for tests', default_branch: 'main', stargazers_count: 7, private: false }],
    [`${api}/commits`, [commit]],
    [`${api}/commits/${SHA}`, { ...commit, files: files.slice(0, 1).map(({ path }) => ({ filename: path })) }],
    [`${api}/git/trees/${SHA}`, { truncated: false, tree: files.map(({ path, content }) => ({ path, type: 'blob', mode: '100644', size: content.length })) }],
  ]);
  if (pull) {
    answers.set(`${api}/pulls/${pull.number}`, { number: pull.number, title: pull.title, body: pull.body, draft: false, user: { login: 'octocat' }, changed_files: pull.files.length });
    answers.set(`${api}/pulls/${pull.number}/files`, pull.files);
  }

  await page.route('https://api.github.com/**', async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { ...CORS, 'access-control-allow-headers': '*, authorization' } });
      return;
    }
    requests.push(request);
    const { failure } = repo;
    const url = new URL(request.url());
    const found = answers.get(url.pathname);
    const page = Number(url.searchParams.get('page') ?? 1);
    const answer = Array.isArray(found) ? found.slice((page - 1) * 100, page * 100) : found;
    if (failure) await route.fulfill({ status: failure.status, headers: { ...CORS, ...failure.headers }, json: failure.body ?? {} });
    else await route.fulfill({ status: answer === undefined ? 404 : 200, headers: CORS, json: answer ?? { message: 'Not Found' } });
  });
  await page.route('https://raw.githubusercontent.com/**', async (route: Route) => {
    requests.push(route.request());
    const { pathname } = new URL(route.request().url());
    const file = files.find(({ path }) => decodeURIComponent(pathname) === `/${owner}/${name}/${SHA}/${path}`);
    await route.fulfill({ status: file ? 200 : 404, headers: CORS, contentType: 'text/plain', body: file?.content ?? '' });
  });
  return requests;
}

export const SMALL_REPO: MockGitHub = {
  owner: 'acme',
  name: 'widgets',
  files: [
    { path: 'README.md', content: '# Widgets\n'.repeat(40) },
    { path: 'package.json', content: '{"name":"widgets"}' },
    { path: 'src/index.ts', content: "import { widget } from './widget';\nexport const app = widget;\n".repeat(8) },
    { path: 'src/widget.ts', content: "import { size } from './size';\nexport const widget = size;\n".repeat(20) },
    { path: 'src/size.ts', content: 'export const size = 4;\n'.repeat(12) },
  ],
  pull: {
    number: 12,
    title: 'Measure widgets in millimetres',
    body: '',
    files: [
      { filename: 'src/size.ts', status: 'modified', additions: 14, deletions: 3 },
      { filename: 'src/units.ts', status: 'added', additions: 120, deletions: 0 },
      { filename: 'src/inches.ts', status: 'removed', additions: 0, deletions: 31 },
    ],
  },
};
