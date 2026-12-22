import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const PORT = 4179;
/** Uses an installed Chrome when there is one. Otherwise run `npx playwright install chromium`. */
const systemChrome = [process.env['CHROME_PATH'], '/usr/bin/google-chrome'].find((path) => path !== undefined && existsSync(path));

export default defineConfig({
  testDir: 'tests/e2e',
  // Software WebGL is slow, so give each page the machine to itself.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 20_000 },
  forbidOnly: Boolean(process.env['CI']),
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    launchOptions: {
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
      ...(systemChrome ? { executablePath: systemChrome } : {}),
    },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
  ],
  // The production build, because only it carries the Content Security Policy.
  webServer: { command: `npx vite build && npx vite preview --port ${PORT} --strictPort`, url: `http://localhost:${PORT}`, reuseExistingServer: false },
});
