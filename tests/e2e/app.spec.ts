import { expect, test, type Page } from '@playwright/test';
import { mockGitHub, SMALL_REPO, type MockGitHub } from './github.ts';

const GITHUB_TOKEN = 'github_pat_e2eSecretToken';
const ANTHROPIC_KEY = 'sk-ant-e2e-secret-key';

/** Everything the page complained about, including Content Security Policy violations, which Chrome logs as errors. */
function collectProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  return problems;
}

async function openCity(page: Page, hash = ''): Promise<void> {
  await page.goto(`/${hash}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

async function selectFile(page: Page, query: string): Promise<void> {
  await page.keyboard.press('/');
  await page.getByRole('combobox', { name: 'Part of a file name or path' }).fill(query);
  await page.keyboard.press('Enter');
}

async function saveSecret(page: Page, field: string, value: string): Promise<void> {
  await page.getByRole('button', { name: 'Settings' }).click();
  const input = page.getByLabel(field, { exact: true });
  await expect(input).toHaveAttribute('type', 'password');
  await input.fill(value);
  await input.press('Enter');
  await expect(page.getByText('In use until you reload.')).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
}

test('opens on a bundled city without calling GitHub', async ({ page }) => {
  const problems = collectProblems(page);
  const requests = await mockGitHub(page, SMALL_REPO);
  await openCity(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('expressjs/express');
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.locator('.sign[data-shown="true"]').first()).toBeVisible();

  await page.getByRole('link', { name: 'pallets/flask' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('pallets/flask');
  await expect(page).toHaveURL(/#\/pallets\/flask$/);
  expect(requests).toHaveLength(0);
  expect(problems).toEqual([]);
});

test('finds and selects a file with the keyboard alone', async ({ page }) => {
  await openCity(page);
  await selectFile(page, 'lib/response');
  const panel = page.getByRole('region', { name: 'response.js' });
  await expect(panel.getByRole('heading', { level: 2 })).toBeFocused();
  await expect(panel.getByRole('link', { name: /Open the source at commit/ })).toHaveAttribute('href', /^https:\/\/github\.com\/expressjs\/express\/blob\/[0-9a-f]{40}\/lib\/response\.js$/);

  await panel.getByRole('list', { name: 'Imported by' }).getByRole('button', { name: 'lib/express.js' }).press('Enter');
  await expect(page.getByRole('region', { name: 'express.js' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'express.js' })).toHaveCount(0);
});

test('says so when a search matches nothing', async ({ page }) => {
  await openCity(page);
  await page.keyboard.press('/');
  await page.getByRole('combobox').fill('no-such-file');
  await expect(page.getByText('No path in this city contains “no-such-file”.', { exact: false })).toBeVisible();
});

test('walks the tour with arrow keys and leaves with Escape', async ({ page }) => {
  await openCity(page);
  await page.getByRole('button', { name: 'Give me a tour' }).click();
  await expect(page.getByText(/^Stop 1 of/)).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText(/^Stop 2 of/)).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByText(/^Stop 1 of/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText(/^Stop/)).toHaveCount(0);
});

test('shows what a pull request touches', async ({ page }) => {
  const problems = collectProblems(page);
  await mockGitHub(page, SMALL_REPO);
  await openCity(page);
  await page.getByLabel(/Repository or pull request/).fill('https://github.com/acme/widgets/pull/12');
  await page.getByRole('button', { name: 'Open', exact: true }).click();

  const panel = page.getByRole('region', { name: 'Measure widgets in millimetres' });
  await expect(panel).toBeVisible();
  await expect(page).toHaveURL(/#\/acme\/widgets\/pull\/12$/);
  await expect(panel.getByRole('heading', { name: 'Impacted files 2' })).toBeVisible();
  await expect(panel.getByRole('list', { name: 'Impacted files at distance 1' })).toContainText('src/widget.ts');
  await expect(panel.getByRole('list', { name: 'Impacted files at distance 2' })).toContainText('src/index.ts');
  await expect(panel.getByRole('list', { name: 'Changed files in the city' })).toContainText('src/units.ts');
  await expect(panel.getByRole('list', { name: 'Changed files not in the city' })).toContainText('src/inches.ts');
  expect(problems).toEqual([]);
});

test('calls impact unknown when imports could not be read', async ({ page }) => {
  await mockGitHub(page, { ...SMALL_REPO, files: [{ path: 'main.go', content: 'package main\n' }] });
  await openCity(page, '#/acme/widgets/pull/12');
  await expect(page.getByRole('heading', { name: 'Impact unknown' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Impacted files/ })).toHaveCount(0);
});

test('explains a rate limit and offers ways on', async ({ page }) => {
  const reset = Math.floor(Date.now() / 1000) + 1800;
  await mockGitHub(page, { ...SMALL_REPO, failure: { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) } } });
  await openCity(page);
  await page.goto('/#/acme/widgets');
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('GitHub is limiting requests from your network');
  const time = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(reset * 1000));
  await expect(alert).toContainText(`The limit resets at ${time}`);
  await expect(alert.getByRole('link', { name: 'honojs/hono' })).toBeVisible();
  await alert.getByRole('button', { name: 'Add a GitHub token' }).click();
  await expect(page.getByLabel('GitHub token', { exact: true })).toBeVisible();
});

test('does not fetch the same city twice, unless asked to', async ({ page }) => {
  const requests = await mockGitHub(page, SMALL_REPO);
  await openCity(page, '#/acme/widgets');
  const spent = requests.length;
  await page.getByRole('link', { name: 'expressjs/express' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('expressjs/express');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('acme/widgets');
  expect(requests).toHaveLength(spent);
  // On a phone the button is in the map key.
  const key = page.getByRole('button', { name: 'Map key' });
  if (await key.isVisible()) await key.click();
  await page.getByRole('button', { name: 'Reload from GitHub' }).click();
  await expect.poll(() => requests.length).toBe(spent * 2);
});

test('shows hostile names and text as plain text', async ({ page }) => {
  const problems = collectProblems(page);
  const markup = '<img src=x onerror=alert(1)>';
  const hostile: MockGitHub = {
    ...SMALL_REPO,
    files: [...SMALL_REPO.files, { path: `src/${markup}.ts`, content: 'export const a = 1;\n' }],
    pull: { number: 12, title: `Fix ${markup}`, body: markup, files: [
      { filename: `src/${markup}.ts`, status: 'modified', additions: 1, deletions: 1 },
      { filename: 'src/safe\u202Esj.exe', status: 'added', additions: 1, deletions: 0 },
      { filename: 'src/zero\u200Bwidth.ts', status: 'added', additions: 1, deletions: 0 },
    ] },
  };
  page.on('dialog', () => problems.push('a dialog opened'));
  await mockGitHub(page, hostile);
  await openCity(page, '#/acme/widgets/pull/12');
  await expect(page.getByRole('heading', { name: `Fix ${markup}` })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Changed files in the city' })).toContainText('src/safe\\u{202E}sj.exe');
  await expect(page.getByRole('list', { name: 'Changed files in the city' })).toContainText('src/zero\\u{200B}width.ts');
  expect(await page.locator('body').innerText()).not.toMatch(/[\u202E\u200B]/);
  await selectFile(page, 'onerror');
  await expect(page.getByRole('heading', { level: 2, name: `${markup}.ts` })).toBeVisible();
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('sends the GitHub token to the API only, and keeps it in memory', async ({ page }) => {
  const requests = await mockGitHub(page, SMALL_REPO);
  await openCity(page);
  await saveSecret(page, 'GitHub token', GITHUB_TOKEN);
  await page.goto('/#/acme/widgets');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('acme/widgets');

  const hosts = (host: string): typeof requests => requests.filter((request) => new URL(request.url()).host === host);
  expect(hosts('api.github.com').length).toBeGreaterThan(0);
  for (const request of hosts('api.github.com')) expect(request.headers()['authorization']).toBe(`Bearer ${GITHUB_TOKEN}`);
  expect(hosts('raw.githubusercontent.com').length).toBeGreaterThan(0);
  for (const request of hosts('raw.githubusercontent.com')) expect(JSON.stringify(await request.allHeaders())).not.toContain(GITHUB_TOKEN);
  for (const request of requests) expect(request.url()).not.toContain(GITHUB_TOKEN);

  const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href, document.body.innerHTML]));
  expect(stored).not.toContain(GITHUB_TOKEN);
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText('In use until you reload.')).toHaveCount(0);
});

test('asks Claude only on request, and shows the answer as text', async ({ page }) => {
  await mockGitHub(page, SMALL_REPO);
  const posts: { headers: Record<string, string>; body: string }[] = [];
  await page.route('https://api.anthropic.com/**', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') posts.push({ headers: request.headers(), body: request.postData() ?? '' });
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      json: { content: [{ type: 'text', text: 'Exports <b>size</b>.' }], stop_reason: 'end_turn' },
    });
  });
  await openCity(page, '#/acme/widgets');
  await saveSecret(page, 'Anthropic API key', ANTHROPIC_KEY);
  await selectFile(page, 'src/size');
  await expect(page.getByText(/to Anthropic\. The cost is billed to your key/)).toBeVisible();
  expect(posts).toHaveLength(0);

  await page.getByRole('button', { name: 'Send file and explain' }).click();
  await expect(page.getByText('Exports <b>size</b>.')).toBeVisible();
  await expect(page.getByText('Written by AI and possibly wrong.')).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(posts[0]?.headers['x-api-key']).toBe(ANTHROPIC_KEY);
  expect(posts[0]?.body).toContain('export const size = 4;');
  expect(posts[0]?.body).not.toContain(ANTHROPIC_KEY);
});

test('follows the system until an hour is chosen, then remembers it', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openCity(page);
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'night');
  await page.getByRole('button', { name: 'Day', exact: true }).click();
  await expect(root).toHaveAttribute('data-theme', 'day');
  const hour = page.getByRole('slider', { name: 'Hour' });
  await expect(hour).toHaveAttribute('aria-valuetext', 'Golden hour');
  await hour.press('Home');
  await expect(hour).toHaveAttribute('aria-valuetext', 'Early morning');
  await page.reload();
  await expect(hour).toHaveAttribute('aria-valuetext', 'Early morning');
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['repocity-time']);
});

test('replays the history of a bundled city', async ({ page }) => {
  await openCity(page);
  await page.getByRole('button', { name: 'Watch it grow' }).click();
  const bar = page.getByRole('region', { name: 'Watch it grow' });
  await bar.getByRole('button', { name: 'Pause' }).click();
  const history = bar.getByRole('slider', { name: 'Point in history' });
  await history.press('Home');
  await expect(bar.getByText('0 of 216 files')).toBeVisible();
  await expect(bar.getByText('July 2009')).toBeVisible();
  await history.press('End');
  await expect(bar.getByText('216 of 216 files')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
});

test('offers no replay when files have no dates', async ({ page }) => {
  await mockGitHub(page, SMALL_REPO);
  await openCity(page, '#/acme/widgets');
  await expect(page.getByRole('button', { name: 'Give me a tour' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Watch it grow' })).toHaveCount(0);
});

test('says when it is offline and loads once the connection is back', async ({ page, context }) => {
  await openCity(page);
  await expect(page.locator('canvas')).toBeVisible();
  await context.setOffline(true);
  await page.evaluate(() => { location.hash = '#/acme/widgets'; });
  await expect(page.getByRole('alert')).toContainText('You are offline');
  await mockGitHub(page, SMALL_REPO);
  await context.setOffline(false);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('acme/widgets');
});

test('moves the map with the keyboard', async ({ page }) => {
  await openCity(page);
  const map = page.getByRole('group', { name: /^3D city of/ });
  await map.press('0');
  const sign = page.locator('.sign[data-shown="true"]').first();
  await expect(sign).toBeVisible();
  await page.waitForTimeout(1500);
  const before = await sign.getAttribute('style');
  await map.press('ArrowRight');
  await expect.poll(() => sign.getAttribute('style')).not.toBe(before);
});

test('works without WebGL', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await openCity(page);
  await expect(page.getByRole('heading', { name: 'The city cannot be drawn here' })).toBeVisible();
  await selectFile(page, 'lib/response');
  await expect(page.getByRole('region', { name: 'response.js' })).toBeVisible();
});

test('rebuilds the city after losing its graphics context', async ({ page }) => {
  await openCity(page);
  await expect(page.locator('.sign[data-shown="true"]').first()).toBeVisible();
  await page.evaluate(() => document.querySelector('canvas')?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext());
  await expect(page.getByRole('heading', { name: 'The browser stopped drawing the city' })).toBeVisible();
  await page.getByRole('button', { name: 'Draw it again' }).click();
  await expect(page.locator('.sign[data-shown="true"]').first()).toBeVisible();
});

test('rejects an address that is not on GitHub', async ({ page }) => {
  await openCity(page);
  await page.getByLabel(/Repository or pull request/).fill('https://example.com/a/b');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Not a GitHub address');
});

test('keeps signs inside the picture and off each other', async ({ page }) => {
  await openCity(page, '#/honojs/hono');
  const signs = page.locator('.sign[data-shown="true"]');
  await expect(signs.first()).toBeVisible();
  // Long enough for the entrance and the web font.
  await page.waitForTimeout(2500);
  const boxes = (await Promise.all((await signs.all()).map((sign) => sign.boundingBox()))).filter((box) => box !== null);
  const viewport = page.viewportSize();
  expect(boxes.length).toBeGreaterThan(1);
  for (const [index, a] of boxes.entries()) {
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(a.x + a.width).toBeLessThanOrEqual(viewport?.width ?? 0);
    for (const b of boxes.slice(index + 1)) {
      const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      expect(overlap).toBe(false);
    }
  }
});

test('stays quick with a thousand changed files', async ({ page }) => {
  const files = Array.from({ length: 1000 }, (_, index) => ({ filename: `src/generated/file${index}.ts`, status: 'added', additions: 5, deletions: 0 }));
  await mockGitHub(page, { ...SMALL_REPO, pull: { number: 12, title: 'Add everything', body: '', files } });
  await openCity(page, '#/acme/widgets/pull/12');
  const list = page.getByRole('list', { name: 'Changed files in the city' });
  await expect(list.getByRole('listitem')).toHaveCount(6);
  await page.getByRole('button', { name: 'Show 100 more of 994' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(106);
});
