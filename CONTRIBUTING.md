# Contributing

You need Node.js 22 or later.

```sh
npm ci
npm run dev        # the site
npm run check      # types, lint, unit tests and build
npm run check:size # download size of the built site
npx playwright install chromium
npm run test:e2e   # browser tests
```

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) first. Its security and honesty rules apply to every change.

## Changing the Action

`action/dist/index.mjs` is committed, because GitHub runs it directly. After changing anything in `action/` or `src/core/`, or updating esbuild, run `npm run build:action` and commit the result. CI fails when the bundle is out of date.

The workflow in `.github/workflows/repocity.yml` links reports to this repository's GitHub Pages address. If the site lives elsewhere, set the repository variable `REPOCITY_URL`.

## Changing pull request signals

- A signal describes the change. It never judges the author or how the code was written.
- Prefer staying silent to being wrong. Add a realistic case to the table in `tests/pr/analyze.test.ts`, including one that must not raise the signal.
- Keep thresholds as named constants.

## Pull requests

Say what changed and why. Add a test for behaviour you add or fix. To report a vulnerability, follow [SECURITY.md](SECURITY.md) instead of opening an issue.
