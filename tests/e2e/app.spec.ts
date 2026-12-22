import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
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

// Most tests are about people who have been here before.
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('repocity-welcomed', '1')));
const arriveForTheFirstTime = (page: Page) => page.addInitScript(() => localStorage.removeItem('repocity-welcomed'));

const announcement = (page: Page) => page.getByRole('status').filter({ hasText: /is ready/ });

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
  await page.getByRole('combobox', { name: 'Part of a file name or path' }).fill('no-such-file');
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
  await page.getByLabel(/^Search GitHub, or enter/).fill('https://github.com/acme/widgets/pull/12');
  await page.getByRole('button', { name: 'Open', exact: true }).click();

  const panel = page.getByRole('region', { name: 'Measure widgets in millimetres' });
  await expect(panel).toBeVisible();
  await expect(page).toHaveURL(/#\/acme\/widgets\/pull\/12$/);
  await expect(panel.getByRole('heading', { name: 'Impacted files 2' })).toBeVisible();
  // Colours show the change here, not how often files changed.
  await expect(page.getByText(/Redder means/)).toHaveCount(0);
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
  // The sun leads all the way to the left end, and the steps move from there.
  await expect(hour).toHaveValue('0');
  await expect(page.getByRole('button', { name: 'Earlier' })).toBeDisabled();
  await page.getByRole('button', { name: 'Later' }).click();
  await expect(hour).toHaveValue('10');
  await page.getByRole('button', { name: 'Earlier' }).click();
  await expect(hour).toHaveAttribute('aria-valuetext', 'Early morning');
  await page.reload();
  await expect(hour).toHaveAttribute('aria-valuetext', 'Early morning');
  expect(await page.evaluate(() => Object.keys(localStorage).sort())).toEqual(['repocity-time', 'repocity-welcomed']);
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
  await expect(page.getByRole('button', { name: 'Watch it grow' })).toHaveCount(0);
});

test('rebuilds the city after losing its graphics context', async ({ page }) => {
  await openCity(page);
  await expect(page.locator('.sign[data-shown="true"]').first()).toBeVisible();
  await page.evaluate(() => document.querySelector('canvas')?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext());
  const message = page.getByRole('heading', { name: 'The browser stopped drawing the city' });
  await expect(message).toBeVisible();
  await page.getByRole('button', { name: 'Draw it again' }).click();
  await expect(page.locator('.sign[data-shown="true"]').first()).toBeVisible();
  await expect(page.getByRole('group', { name: /^3D city of/ })).toBeFocused();
  // Fiber loses the context of the discarded canvas on purpose, half a second later.
  await page.waitForTimeout(1500);
  await expect(message).toHaveCount(0);
});

test('rejects an address that is not on GitHub', async ({ page }) => {
  await openCity(page);
  await page.getByLabel(/^Search GitHub, or enter/).fill('https://example.com/a/b');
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
  // The name plate and the introduction must stay inside too, however many cities are listed.
  for (const card of await page.locator('.left-column > *, .name-plate').all()) {
    const box = await card.boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((viewport?.width ?? 0) - 12);
  }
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

test('links to a file and keeps the address in step without filling the history', async ({ page }) => {
  await openCity(page, '#/expressjs/express/file/lib/response.js');
  await expect(page.getByRole('region', { name: 'response.js' })).toBeVisible();
  const entries = await page.evaluate(() => history.length);
  await selectFile(page, 'lib/utils');
  await expect(page).toHaveURL(/#\/expressjs\/express\/file\/lib\/utils\.js$/);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/#\/expressjs\/express$/);
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

test('copies a link to the selected file', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openCity(page, '#/expressjs/express/file/lib/response.js');
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^http:\/\/localhost:\d+\/#\/expressjs\/express\/file\/lib\/response\.js$/);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save picture' }).click();
  await page.getByRole('button', { name: 'Copy badge' }).click();
  await expect(page.getByRole('button', { name: 'Badge copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^\[!\[View as a city\]\(http:\/\/localhost:\d+\/badge\.svg\)\]\(http:\/\/localhost:\d+\/#\/expressjs\/express\)$/);
});

test('explains links that lead nowhere', async ({ page }) => {
  await openCity(page, '#/expressjs/express/file/lib/%3Cb%3Egone.js');
  await expect(page.getByRole('alert')).toContainText('This city has no such file');
  await expect(page.getByRole('alert')).toContainText('lib/<b>gone.js');
  for (const broken of ['file/../../secret', 'file/%E0%A4%A', 'pull/0', 'pull/12/files', 'wiki/Home']) {
    await page.goto(`/#/expressjs/express/${broken}`);
    await expect(page.getByRole('alert')).toContainText('That is not a GitHub address');
  }
});

test('saves the view as a postcard', async ({ page }) => {
  const problems = collectProblems(page);
  await openCity(page);
  await expect(page.locator('.sign[data-shown="true"]').first()).toBeVisible();
  await page.getByRole('button', { name: 'Save picture' }).click();
  for (const [button, name, width, height] of [
    ['Save landscape', 'repocity-expressjs-express-landscape.png', 1800, 1200],
    ['Save square', 'repocity-expressjs-express-square.png', 1400, 1400],
  ] as const) {
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: button }).click();
    const file = await downloading;
    expect(file.suggestedFilename()).toBe(name);
    const png = await readFile(await file.path());
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width, height]);
    // A blank picture would compress to a few kilobytes.
    expect(png.length).toBeGreaterThan(500_000);
  }
  await expect(page.getByText('Saved to your downloads.')).toBeVisible();
  expect(problems).toEqual([]);
});

test('opens every built-in city without calling GitHub', async ({ page }) => {
  test.setTimeout(120_000);
  const requests = await mockGitHub(page, SMALL_REPO);
  const index = JSON.parse(await readFile('public/snapshots/index.json', 'utf8')) as { owner: string; name: string; files: number }[];
  await openCity(page);
  await expect(page.getByRole('navigation', { name: 'Bundled cities' }).getByRole('link')).toHaveCount(index.length - 1);
  for (const { owner, name, files } of index) {
    await page.goto(`/#/${owner}/${name}`);
    await expect(announcement(page)).toHaveText(`${owner}/${name} is ready, ${files} files`);
  }
  expect(requests).toHaveLength(0);
});

test('does not turn to GitHub when its own files are broken', async ({ page }) => {
  const requests = await mockGitHub(page, SMALL_REPO);
  await page.route('**/snapshots/index.json', (route) => route.fulfill({ status: 500 }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('A built-in city could not be opened');
  expect(requests).toHaveLength(0);
});

test('tells a GitHub outage from a missing connection', async ({ page }) => {
  await mockGitHub(page, { ...SMALL_REPO, failure: { status: 503 } });
  await openCity(page);
  await page.goto('/#/acme/widgets');
  await expect(page.getByRole('alert')).toContainText('GitHub is having trouble');
});

test('introduces itself until something is opened', async ({ page }) => {
  await arriveForTheFirstTime(page);
  await openCity(page, '#/pallets/flask');
  const introduction = page.getByText(/^Each building is a file\. Redder means it changed more often\. (?:Click|Tap) one, or open your own repository\.$/);
  await expect(introduction).toBeVisible();
  await page.getByRole('button', { name: 'Give me a tour' }).click();
  await expect(introduction).toHaveCount(0);
  await expect(page.getByText('Each building is a file. Redder means it changed more often.', { exact: true })).toBeVisible();
});

test('tries again by itself once a token is saved', async ({ page }) => {
  const limited: MockGitHub = { ...SMALL_REPO, failure: { status: 403, headers: { 'x-ratelimit-remaining': '0' } } };
  await mockGitHub(page, limited);
  await openCity(page);
  await page.goto('/#/acme/widgets');
  await page.getByRole('button', { name: 'Add a GitHub token' }).click();
  delete limited.failure;
  const input = page.getByLabel('GitHub token', { exact: true });
  await input.fill(GITHUB_TOKEN);
  await input.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('acme/widgets');
});

test('admits what it cannot know about languages it does not read', async ({ page }) => {
  const change = (...paths: string[]): MockGitHub => ({
    ...SMALL_REPO,
    pull: { number: 12, title: 'Change', body: '', files: paths.map((filename) => ({ filename, status: 'modified', additions: 5, deletions: 1 })) },
  });
  await mockGitHub(page, change('src/engine.go'));
  await openCity(page, '#/acme/widgets/pull/12');
  await expect(page.getByRole('heading', { name: 'Impact unknown' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Impacted files/ })).toHaveCount(0);

  await mockGitHub(page, change('src/engine.go', 'src/size.ts'));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Impacted files 2' })).toBeVisible();
  await expect(page.getByText('What depends on those is unknown.')).toBeVisible();
});

test('goes back to the city on screen when a load is cancelled', async ({ page }) => {
  await mockGitHub(page, SMALL_REPO);
  await page.route('https://api.github.com/**', () => { /* Never answers. */ });
  await openCity(page, '#/expressjs/express/file/lib/response.js');
  await page.goto('/#/acme/widgets');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/#\/expressjs\/express\/file\/lib\/response\.js$/);
  await expect(page.getByRole('region', { name: 'response.js' })).toBeVisible();
});

test('gives the focus back when something closes', async ({ page }) => {
  await openCity(page);
  const grow = page.getByRole('button', { name: 'Watch it grow' });
  await grow.press('Enter');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(grow).toBeFocused();

  await mockGitHub(page, SMALL_REPO);
  await page.route('https://api.github.com/**', () => { /* Never answers. */ });
  await page.goto('/#/acme/widgets');
  await page.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(false);
});

test('accepts clone addresses, trailing slashes and links to a file on GitHub', async ({ page }) => {
  await mockGitHub(page, SMALL_REPO);
  await openCity(page);
  const open = async (address: string): Promise<void> => {
    await page.getByLabel(/^Search GitHub, or enter/).fill(address);
    await page.keyboard.press('Enter');
  };
  await open('git@github.com:acme/widgets.git');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('acme/widgets');
  await page.goto('/#/expressjs/express/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('expressjs/express');

  await open('https://github.com/expressjs/express/blob/feature/new-router/lib/response.js#L10');
  await expect(page.getByRole('region', { name: 'response.js' })).toBeVisible();
  await expect(page).toHaveURL(/\/file\/lib\/response\.js$/);
  await page.keyboard.press('Escape');

  await open('https://github.com/expressjs/express/blob/master/lib/gone.js');
  await expect(page.getByRole('alert')).toContainText('lib/gone.js');
  await selectFile(page, 'lib/utils');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('refuses a key that could not be sent', async ({ page }) => {
  await openCity(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  const input = page.getByLabel('Anthropic API key', { exact: true });
  await input.fill('sk-ant-\u2026copied');
  await input.press('Enter');
  await expect(page.getByText(/special character that no key contains/)).toBeVisible();
  await expect(page.getByText('In use until you reload.')).toHaveCount(0);
});

test('says when an AI answer is cut off or empty', async ({ page }) => {
  await mockGitHub(page, SMALL_REPO);
  let answer: unknown;
  let sent = '';
  await page.route('https://api.anthropic.com/**', async (route) => {
    sent = route.request().postData() ?? sent;
    await route.fulfill({ headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, json: answer });
  });
  await openCity(page, '#/acme/widgets');
  await saveSecret(page, 'Anthropic API key', ANTHROPIC_KEY);
  await selectFile(page, 'src/size');

  answer = { content: [{ type: 'thinking', thinking: 'Private notes' }, { type: 'text', text: 'It exports' }], stop_reason: 'max_tokens' };
  await page.getByRole('button', { name: 'Send file and explain' }).click();
  await expect(page.getByText('It exports')).toBeVisible();
  await expect(page.getByText('The answer reached its length limit and stops early.')).toBeVisible();
  await expect(page.getByText('Private notes')).toHaveCount(0);
  expect(JSON.parse(sent)).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 2000, output_config: { effort: 'low' } });

  answer = { content: [{ type: 'thinking', thinking: 'Private notes' }], stop_reason: 'max_tokens' };
  await page.getByRole('button', { name: 'Send again' }).click();
  await expect(page.getByText('Claude reached its length limit before writing an answer. Try again.')).toBeVisible();
  answer = { content: [], stop_reason: 'end_turn' };
  await page.getByRole('button', { name: 'Send again' }).click();
  await expect(page.getByText('Claude returned an empty answer for this file. Try again.')).toBeVisible();
});

test('keeps touch targets large on a phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Only phones and small tablets are used by touch.');
  await openCity(page);
  /** Links and buttons smaller than 44 by 44 pixels. Links inside a sentence are exempt. */
  const tooSmall = (): Promise<string[]> => page.evaluate(() =>
    [...document.querySelectorAll('button, a, summary, input')]
      .filter((element) => element.checkVisibility() && !(element.matches('a') && element.closest('p')))
      .map((element) => ({ name: element.getAttribute('aria-label') ?? element.textContent, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && (box.width < 43.5 || box.height < 43.5))
      .map(({ name, box }) => `${name} ${Math.round(box.width)}x${Math.round(box.height)}`));
  expect(await tooSmall()).toEqual([]);
  for (const name of ['Find a file', 'Watch it grow', 'Map key', 'Settings', 'Save picture', 'Give me a tour']) {
    await page.getByRole('button', { name, exact: true }).click();
    expect(await tooSmall()).toEqual([]);
    await page.keyboard.press('Escape');
  }
  await selectFile(page, 'lib/response');
  expect(await tooSmall()).toEqual([]);
});

test('makes room for the progress of a reload on a phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Panels do not cover the progress on wide screens.');
  await mockGitHub(page, SMALL_REPO);
  await openCity(page, '#/acme/widgets');
  await page.getByRole('button', { name: 'Map key' }).click();
  await page.route('https://api.github.com/**', () => { /* Never answers. */ });
  await page.getByRole('button', { name: 'Reload from GitHub' }).click();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Map key' })).toHaveCount(0);
});

test('keeps cards apart on a phone held sideways', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Wide screens have their own layout.');
  await page.setViewportSize({ width: 844, height: 390 });
  await openCity(page);
  await expect(page.locator('.sign[data-shown="true"]').first()).toBeVisible();
  const plate = await page.locator('.left-column').boundingBox();
  const dial = await page.locator('.corner-card').boundingBox();
  expect((plate?.y ?? 0) + (plate?.height ?? 0)).toBeLessThan(dial?.y ?? 0);
});

test('does not mistake pauses between frames for a slow device', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ ...(baseURL ? { baseURL } : {}), deviceScaleFactor: 2, reducedMotion: 'reduce', viewport: { width: 500, height: 420 } });
  const page = await context.newPage();
  await openCity(page);
  await expect(page.locator('.sign[data-shown="true"]').first()).toBeVisible();
  const sharpness = (): Promise<number> => page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.clientWidth);
  const before = await sharpness();
  await page.locator('.stage').focus();
  for (let press = 0; press < 40; press += 1) {
    await page.keyboard.press(press % 2 ? 'ArrowLeft' : 'ArrowRight');
    await page.waitForTimeout(150);
  }
  expect(await sharpness()).toBe(before);
  await context.close();
});

for (const [hour, time] of [['day', '0.5'], ['dusk', '0.7'], ['night', '1']] as const) {
  test(`has no accessibility violations by ${hour}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((value) => localStorage.setItem('repocity-time', value), time);
    await mockGitHub(page, SMALL_REPO);
    const check = async (state: string): Promise<void> => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => `${state}: ${id} ${nodes.map(({ target }) => String(target)).join(', ')}`)).toEqual([]);
    };
    await openCity(page);
    await check('overview');
    const details = page.locator('.key-card summary');
    if (await details.isVisible()) {
      await details.click();
      await check('open key card');
    }
    for (const name of ['Find a file', 'Give me a tour', 'Watch it grow', 'Map key', 'Settings', 'Save picture']) {
      const button = page.getByRole('button', { name, exact: true });
      if (!(await button.isVisible())) continue;
      await button.click();
      await check(name);
      await page.keyboard.press('Escape');
    }
    await selectFile(page, 'lib/response');
    await check('file');
    await page.goto('/#/expressjs/express/file/nowhere.js');
    await expect(page.getByRole('alert')).toBeVisible();
    await check('missing file');
    await page.goto('/#/acme/widgets/pull/12');
    await expect(page.getByRole('heading', { name: 'What to check' })).toBeVisible();
    await check('pull request');
    await page.goto('/#/acme/not-there');
    await expect(page.getByRole('alert')).toBeVisible();
    await check('failed load');
  });
}

test('keeps the cards on the left apart in a short window', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Phones have no cards on the left.');
  await page.setViewportSize({ width: 1024, height: 540 });
  await page.goto('./');
  await page.getByText('Shapes and sources').click();
  const place = await page.locator('.place').boundingBox();
  const key = await page.getByRole('complementary', { name: 'Map key' }).boundingBox();
  if (!place || !key) throw new Error('A card is missing');
  expect(place.y + place.height).toBeLessThan(key.y);
  expect(key.y + key.height).toBeLessThanOrEqual(540);
});

test('keeps Next in one place, and leads back to the tour from a file', async ({ page }) => {
  await openCity(page);
  await page.getByRole('button', { name: 'Give me a tour' }).click();
  const next = page.getByRole('button', { name: 'Next' });
  // The panel slides in first.
  await page.locator('.panel').evaluate((panel) => Promise.all(panel.getAnimations().map((animation) => animation.finished)));
  const start = await next.boundingBox();
  for (const stop of [2, 3, 4]) {
    await next.click();
    await expect(page.getByText(new RegExp(`^Stop ${stop} of`))).toBeVisible();
    expect(await next.boundingBox()).toEqual(start);
    await expect(next).toBeFocused();
  }
  await page.getByRole('list', { name: 'Buildings highlighted at this stop' }).getByRole('button').first().click();
  await expect(page.getByText(/^Stop/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to the tour' }).click();
  await expect(page.getByText(/^Stop 4 of/)).toBeVisible();
});

test('searches GitHub by name, and shows what it finds as text', async ({ page }) => {
  await openCity(page);
  await page.route('https://api.github.com/search/**', (route) => route.fulfill({
    json: { items: [
      { name: 'gadgets', owner: { login: 'acme' }, description: '<img src=x onerror=alert(1)>', stargazers_count: 1 },
      { name: 'widgets', owner: { login: 'acme' }, description: null, stargazers_count: 12 },
    ] },
  }));
  const box = page.getByRole('combobox', { name: /^Search GitHub/ });
  await box.fill('widget');
  await expect(page.getByRole('option')).toHaveCount(2);
  await expect(page.getByText('<img src=x onerror=alert(1)>')).toBeVisible();
  await box.press('Escape');
  await expect(page.getByRole('option')).toHaveCount(0);
  await box.press('s');
  await expect(page.getByRole('option')).toHaveCount(2);
  await box.press('ArrowDown');
  await box.press('Enter');
  await expect(page).toHaveURL(/#\/acme\/widgets$/);
  await expect(page.getByRole('option')).toHaveCount(0);
});

test('covers the change of city, and remembers the last three searches', async ({ page }) => {
  await openCity(page);
  const box = page.getByRole('combobox', { name: /^Search GitHub/ });
  for (const name of ['honojs/hono', 'pallets/flask', 'vuejs/core', 'Textualize/rich']) {
    await box.fill(name);
    await box.press('Enter');
    await expect(page.getByRole('region', { name: 'Loading' })).toContainText(name);
    await expect(announcement(page)).toContainText(`${name} is ready`);
  }
  await expect(page.getByRole('region', { name: 'Loading' })).toHaveCount(0);
  await page.reload();
  await expect(announcement(page)).toHaveText(/is ready/);
  await box.focus();
  await expect(page.getByRole('option')).toHaveText(['Textualize/rich', 'vuejs/core', 'pallets/flask']);
  await box.press('ArrowDown');
  await box.press('ArrowDown');
  await box.press('Enter');
  await expect(announcement(page)).toContainText('vuejs/core is ready');
  await box.focus();
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByRole('option')).toHaveCount(0);
});

test('opens a repository again after a reload without asking GitHub', async ({ page }) => {
  const github = await mockGitHub(page, SMALL_REPO);
  await openCity(page, '#/acme/widgets');
  await expect(announcement(page)).toContainText('acme/widgets is ready');
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('repocity-cities')).keys()).length)).toBe(1);
  const asked = github.length;
  await page.reload();
  await expect(announcement(page)).toContainText('acme/widgets is ready');
  expect(github.length).toBe(asked);
  await page.getByRole('button', { name: 'Find a file' }).click();
  await expect(page.getByRole('option').first()).toBeVisible();
});

test('welcomes a first visit, and leads to the visitor’s own repositories', async ({ page }) => {
  await arriveForTheFirstTime(page);
  await openCity(page);
  const welcome = page.getByRole('dialog', { name: 'See any codebase as a city' });
  await expect(welcome).toBeVisible();
  expect((await new AxeBuilder({ page }).include('.welcome').analyze()).violations).toEqual([]);
  await page.route('https://api.github.com/search/**', (route) => route.fulfill({
    json: { items: ['app', 'site', 'notes'].map((name) => ({ name, owner: { login: 'octocat' }, description: null, stargazers_count: 0 })) },
  }));
  await welcome.getByLabel('Start with your own code').fill('octocat');
  await welcome.getByRole('button', { name: 'Find my repos' }).click();
  await expect(welcome).toHaveCount(0);
  await expect(page.getByRole('option')).toHaveCount(3);
  expect(await page.evaluate(() => localStorage.getItem('repocity-welcomed'))).toBe('1');
});

test('starts the tour from the welcome, and does not greet people who follow a link', async ({ page }) => {
  await arriveForTheFirstTime(page);
  await openCity(page, '#/pallets/flask');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('about:blank');
  await openCity(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Take the tour' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText(/^Stop 1 of/)).toBeVisible();
});
