import { describe, expect, it } from 'vitest';
import { createGraph } from '../../src/core/graph.ts';
import { analyzePullRequest } from '../../src/core/pr/analyze.ts';
import type { PullRequest } from '../../src/core/types.ts';
import { file, find, pull, raised } from './helpers.ts';

const TEMPLATE = '## Summary\n<!-- What does this change? -->\n\n## Checklist\n- [ ] Tests added\n- [ ] Docs updated\n\nFixes #\n';

describe('realistic pull requests', () => {
  const cases: { name: string; pr: Partial<PullRequest>; expected: string[] }[] = [
    {
      name: 'focused fix with a test',
      pr: { files: [file('src/upload.ts', 30, 4), file('tests/upload.test.ts', 40, 0)] },
      expected: [],
    },
    {
      name: 'typo in a source comment, no description',
      pr: { title: 'Fix typo', body: '', files: [file('src/upload.ts', 1, 1)] },
      expected: [],
    },
    {
      name: 'typo in the readme, no description',
      pr: { title: 'Fix typo', body: '', files: [file('README.md', 1, 1)] },
      expected: [],
    },
    {
      name: 'dependabot npm bump',
      pr: { title: 'Bump vite from 8.4.4 to 8.4.5', body: '', author: 'dependabot[bot]', files: [file('package.json', 1, 1), file('package-lock.json', 900, 700)] },
      expected: [],
    },
    {
      name: 'indirect dependency bump that only touches the lockfile',
      pr: { title: 'Bump minimist from 1.2.5 to 1.2.8', body: '', files: [file('package-lock.json', 4, 4)] },
      expected: [],
    },
    {
      name: 'deleting a dead module',
      pr: { title: 'Remove legacy exporter', body: 'Nothing has used it since v3.', files: [file('src/legacy/export.ts', 0, 1800, 'removed'), file('tests/export.test.ts', 0, 300, 'removed'), file('src/index.ts', 0, 1)] },
      expected: [],
    },
    {
      name: 'moving files without edits',
      pr: { title: 'Move helpers', body: '', files: Array.from({ length: 40 }, (_, i) => file(`src/area${i}/helper.ts`, 0, 0, 'renamed')) },
      expected: [],
    },
    {
      name: 'large revert',
      pr: { title: 'Revert "New billing engine"', body: 'Reverts acme/app#41', files: [file('src/billing/engine.ts', 100, 1500)] },
      expected: [],
    },
    {
      name: 'draft in progress',
      pr: { title: 'New billing engine', body: '', draft: true, files: [file('src/billing/engine.ts', 1500, 0, 'added')] },
      expected: [],
    },
    {
      name: 'repeated one-line edit across packages',
      pr: { title: 'Rename logger import', body: 'The old name is deprecated.', files: [...'abcdefghijkl'].flatMap((p) => [file(`packages/${p}/src/one.ts`, 2, 2), file(`packages/${p}/src/two.ts`, 2, 2), file(`packages/${p}/src/three.ts`, 2, 2), file(`packages/${p}/test/one.test.ts`, 1, 1)]) },
      expected: [],
    },
    {
      name: 'sprawling change from an untouched template',
      pr: { title: 'Improvements', body: TEMPLATE, files: ['auth', 'billing', 'search', 'email', 'reports'].map((area) => file(`src/${area}/index.ts`, 280, 40)) },
      expected: ['description:warn', 'tests:warn', 'scope:note', 'size:warn', 'sensitive:note'],
    },
    {
      name: 'workflow edit bundled with source',
      pr: { files: [file('src/upload.ts'), file('src/upload.test.ts'), file('.github/workflows/release.yml', 3, 1)] },
      expected: ['sensitive:note'],
    },
    {
      name: 'hand-edited bundle',
      pr: { files: [file('dist/index.js', 40, 2)] },
      expected: ['generated:warn'],
    },
    {
      name: 'no files at all',
      pr: { files: [] },
      expected: [],
    },
  ];

  it.each(cases)('$name', ({ pr, expected }) => {
    const report = analyzePullRequest(pull(pr), null);
    expect(raised(report)).toEqual(expected);
    expect(report.signals).toHaveLength(6);
    for (const { detail, evidence } of report.signals) {
      expect(detail).not.toBe('');
      expect(evidence.length > 0).toBe((pr.files ?? [file('x')]).length > 0);
    }
  });

  it('gives the same signals whoever the author is', () => {
    const files = [file('src/a.ts', 300, 0)];
    const human = analyzePullRequest(pull({ body: '', files, author: 'octocat' }), null);
    const bot = analyzePullRequest(pull({ body: '', files, author: 'some-agent[bot]' }), null);
    expect(bot).toEqual(human);
  });
});

describe('description', () => {
  const level = (body: string) => find(analyzePullRequest(pull({ body, files: [file('src/a.ts', 60, 0)] }), null), 'description');

  it.each([
    ['Closes #12'],
    ['Adds a retry because the API drops connections.'],
    ['## What\nAdd a retry button\n## Why\nUsers lose their work otherwise.'],
    ['https://linear.app/acme/issue/ENG-4'],
    ['アップロードに失敗した場合に再試行します。'],
  ])('accepts %j', (body) => { expect(level(body).level).toBe('ok'); });

  it('notes a description without a reason', () => {
    expect(level('Add a retry button to the upload dialog.').level).toBe('note');
  });

  it.each([
    [TEMPLATE],
    ['Please include a summary of the change.\n\n**Type of change:**\n- [x] Bug fix'],
    ['<!-- never closed\nThis is because of reasons'],
  ])('recognises template-only text %#', (body) => {
    expect(level(body)).toMatchObject({ level: 'warn', title: 'Description is only a template' });
  });

  it('stays fast on a body made of unclosed comments', () => {
    const started = performance.now();
    level('<!--'.repeat(500_000));
    level(`${'<!-- -->'.repeat(50_000)}`);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('is gentler for docs', () => {
    const report = analyzePullRequest(pull({ body: '', files: [file('docs/guide.md', 80, 0)] }), null);
    expect(raised(report)).toEqual(['description:note']);
  });
});

describe('tests', () => {
  const tests = (paths: string[]) => find(analyzePullRequest(pull({ files: paths.map((path) => file(path, 60, 0)) }), null), 'tests');

  it.each([
    ['src/a.ts', 'src/__tests__/a.ts'], ['src/a.ts', 'src/a.spec.ts'], ['app/a.py', 'app/test_a.py'], ['pkg/a.go', 'pkg/a_test.go'],
    ['lib/a.rb', 'spec/a_spec.rb'], ['src/main/java/A.java', 'src/test/java/ATest.java'], ['App/A.cs', 'App.Tests/AFixture.cs'],
    ['Sources/A.swift', 'AppTests/A.swift'], ['src/a.cc', 'src/a_unittest.cc'],
  ])('sees the test for %s in %s', (source, test) => { expect(tests([source, test]).level).toBe('ok'); });

  it.each(['src/latest.ts', 'src/contest.ts', 'src/contests/list.ts', 'src/inspect.ts', 'src/UNIT.java', 'src/tools/search.ts'])(
    'treats %s as source', (path) => { expect(tests([path]).level).toBe('note'); });

  it.each(['README.md', 'docs/api/example.ts', 'vite.config.ts', 'src/types.d.ts', 'scripts/release.ts', 'src/theme.css', 'config/app.yaml', 'src/lib.rs'])(
    'does not expect tests for %s', (path) => { expect(tests([path]).level).toBe('ok'); });

  it('names existing tests that reach the change', () => {
    const graph = createGraph([{ from: 'tests/a.test.ts', to: 'src/index.ts' }, { from: 'src/index.ts', to: 'src/a.ts' }]);
    const signal = find(analyzePullRequest(pull({ files: [file('src/a.ts', 300, 0)] }), graph), 'tests');
    expect(signal.level).toBe('note');
    expect(signal.evidence).toEqual(['src/a.ts', 'tests/a.test.ts']);
  });

  it('warns when tests are deleted while source grows', () => {
    const report = analyzePullRequest(pull({ files: [file('src/a.ts', 40, 0), file('src/a.test.ts', 0, 80, 'removed')] }), null);
    expect(find(report, 'tests')).toMatchObject({ level: 'warn', evidence: ['src/a.test.ts', 'src/a.ts'] });
  });

  it('makes no claim when the file list is incomplete', () => {
    const report = analyzePullRequest(pull({ files: [file('src/a.ts', 300, 0)], filesTruncated: true }), null);
    expect(find(report, 'tests').level).toBe('ok');
    expect(find(report, 'size').detail).toContain('At least 300 lines');
  });
});

describe('scope', () => {
  const areas = ['billing', 'search', 'email', 'reports'];
  const files = areas.map((area) => file(`packages/${area}/src/index.ts`));
  const scope = (edges: [string, string][]) =>
    find(analyzePullRequest(pull({ files }), createGraph(edges.map(([from, to]) => ({ from, to })))), 'scope');

  it('notes areas that have no path between them', () => {
    const signal = scope(areas.map((area) => ['apps/web/main.ts', `packages/${area}/src/index.ts`]));
    expect(signal.level).toBe('note');
    expect(signal.evidence).toHaveLength(4);
  });

  it('accepts a feature that runs through dependent packages', () => {
    expect(scope([
      ['packages/search/src/client.ts', 'packages/billing/src/index.ts'],
      ['packages/search/src/index.ts', 'packages/email/src/index.ts'],
      ['packages/reports/src/index.ts', 'packages/search/src/client.ts'],
    ]).level).toBe('ok');
  });

  it('does not treat areas missing from the graph as unrelated', () => {
    expect(scope([['apps/web/main.ts', 'packages/billing/src/index.ts']]).level).toBe('ok');
  });

  it('says links are unknown when there is no graph', () => {
    const signal = find(analyzePullRequest(pull({ files }), null), 'scope');
    expect(signal).toMatchObject({ level: 'ok', detail: '4 areas changed. Links between them are unknown.' });
  });
});

describe('size', () => {
  it('leaves out lock, generated, vendored and deleted files', () => {
    const report = analyzePullRequest(pull({
      files: [file('src/a.ts', 50, 0), file('yarn.lock', 9000, 0), file('package.json', 1, 0), file('vendor/x/y.go', 9000, 0), file('dist/a.min.js', 9000, 0), file('src/old.ts', 0, 9000, 'removed')],
    }), null);
    expect(find(report, 'size')).toMatchObject({ level: 'ok', detail: '51 lines to review in 2 files. Not counted: 3 lock, generated or vendored files. Not counted: 1 deleted file.' });
  });
});

describe('sensitive', () => {
  const sensitive = (path: string) => find(analyzePullRequest(pull({ files: [file(path), file('src/z.ts')] }), null), 'sensitive').level;

  it.each(['.github/workflows/ci.yml', 'action.yml', 'src/auth/session.ts', 'src/OAuthClient.ts', 'lib/encrypt.py', 'Dockerfile', 'docker/api.Dockerfile', 'scripts/postinstall.js', 'package.json', '.npmrc', 'bin/tool.exe', '.github/CODEOWNERS'])(
    'flags %s', (path) => { expect(sensitive(path)).toBe('note'); });

  it.each(['src/author.ts', 'src/tokenizer.ts', 'docs/auth.md', 'tests/auth.test.ts', 'src/login.css', 'src/setup/index.ts', 'src/composer.ts'])(
    'leaves %s alone', (path) => { expect(sensitive(path)).toBe('ok'); });
});

describe('renames', () => {
  it('flags a workflow that was moved out of place', () => {
    const moved = { ...file('attic/ci.yml', 0, 0, 'renamed'), previousPath: '.github/workflows/ci.yml' };
    expect(find(analyzePullRequest(pull({ files: [moved] }), null), 'sensitive')).toMatchObject({ level: 'note', evidence: ['.github/workflows/ci.yml'] });
  });

  it('finds existing tests and area links through old paths', () => {
    const areas = ['billing', 'search', 'email'];
    const files = areas.map((area) => ({ ...file(`packages/${area}/src/new.ts`, 60, 0, 'renamed'), previousPath: `packages/${area}/src/old.ts` }));
    const graph = createGraph([
      { from: 'packages/search/src/old.ts', to: 'packages/billing/src/old.ts' },
      { from: 'packages/email/src/old.ts', to: 'packages/search/src/old.ts' },
      { from: 'packages/email/test/old.test.ts', to: 'packages/email/src/old.ts' },
    ]);
    const report = analyzePullRequest(pull({ files }), graph);
    expect(find(report, 'tests')).toMatchObject({ level: 'note' });
    expect(find(report, 'tests').evidence).toContain('packages/email/test/old.test.ts');
    expect(find(report, 'scope').detail).toContain('linked by imports');
  });
});

describe('generated', () => {
  const generated = (title: string, paths: string[]) => find(analyzePullRequest(pull({ title, files: paths.map((path) => file(path)) }), null), 'generated').level;

  it('notes a lockfile without any manifest of its ecosystem', () => {
    expect(generated('Retry uploads', ['src/a.ts', 'package-lock.json'])).toBe('note');
    expect(generated('Retry uploads', ['Cargo.toml', 'package-lock.json'])).toBe('note');
  });

  it('accepts a root lockfile with a workspace manifest', () => {
    expect(generated('Add zod', ['packages/api/package.json', 'pnpm-lock.yaml'])).toBe('ok');
  });

  it('accepts build output next to its source', () => {
    expect(generated('Rebuild', ['proto/user.proto', 'gen/user.pb.go'])).toBe('ok');
    expect(generated('Rebuild', ['action/main.ts', 'action/dist/index.mjs'])).toBe('ok');
  });
});

describe('impact', () => {
  const graph = createGraph([
    { from: 'src/b.ts', to: 'src/a.ts' }, { from: 'src/B.ts', to: 'src/a.ts' }, { from: 'src/c.ts', to: 'src/b.ts' }, { from: 'src/changed.ts', to: 'src/a.ts' },
  ]);

  it('lists unchanged dependents by distance, then path', () => {
    const report = analyzePullRequest(pull({ files: [file('src/a.ts'), file('src/changed.ts')] }), graph);
    expect(report.impactKnown).toBe(true);
    expect(report.impacted).toEqual([{ path: 'src/B.ts', distance: 1 }, { path: 'src/b.ts', distance: 1 }, { path: 'src/c.ts', distance: 2 }]);
  });

  it('follows renamed files by their old path and never lists a changed file', () => {
    const renamed = (from: string, to: string) => ({ ...file(to, 0, 0, 'renamed'), previousPath: from });
    const report = analyzePullRequest(pull({ files: [renamed('src/a.ts', 'lib/a.ts'), renamed('src/b.ts', 'lib/b.ts')] }), graph);
    // src/b.ts imports src/a.ts, but it is part of the change under its new name.
    expect(report.impacted.map(({ path }) => path)).toEqual(['src/B.ts', 'src/c.ts', 'src/changed.ts']);
  });

  it('ignores an old path on a file that was not renamed', () => {
    const copied = { ...file('lib/a.ts', 5, 0, 'other'), previousPath: 'src/a.ts' };
    expect(analyzePullRequest(pull({ files: [copied] }), graph).impacted).toEqual([]);
  });

  it('is unknown without a graph', () => {
    expect(analyzePullRequest(pull(), null)).toMatchObject({ impactKnown: false, impacted: [] });
  });

  it('does not depend on file order or change its input', () => {
    const files = [file('src/a.ts'), file('lib/z.ts', 90), file('README.md')];
    const before = structuredClone(files);
    const forward = analyzePullRequest(pull({ files }), graph);
    const backward = analyzePullRequest(pull({ files: [...files].reverse() }), graph);
    expect(backward.signals).toEqual(forward.signals);
    expect(files).toEqual(before);
  });
});
