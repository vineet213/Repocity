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
      expected: ['tests:warn', 'size:warn'],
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

describe('fail-on: warn', () => {
  const warns = (files: PullRequest['files'], graph = createGraph([])) =>
    analyzePullRequest(pull({ files }), graph).signals.some(({ level }) => level === 'warn');

  const failing: [string, PullRequest['files']][] = [
    ['untested source', [file('src/pay.ts', 300, 0)]],
    ['unrelated areas', [...'abcde'].map((area) => file(`packages/${area}/src/x.ts`, 30, 0))],
    ['size', [file('docs/all.md', 1500, 0)]],
    ['build output', [file('dist/x.js', 9, 0)]],
    ['hidden characters', [file('src/a\u202Eb.md', 1, 0)]],
  ];
  const fillers = [
    'zz/a\tb.txt', 'a\tb.md', 'notes.txt', 'logo.png', 'README.md', 'package-lock.json', '.github/workflows/x.yml',
    'src/\u202Ex.ts', `${'d/'.repeat(500)}x.txt`, 'vendor/x.go',
  ];

  it.each(failing)('%s still warns whatever one file is added', (_name, files) => {
    const graph = createGraph([...'abcde'].map((area) => ({ from: 'app.ts', to: `packages/${area}/src/x.ts` })));
    expect(warns(files, graph)).toBe(true);
    for (const filler of fillers) expect([filler, warns([...files, file(filler, 1, 0)], graph)]).toEqual([filler, true]);
  });

  it('accepts any source file as the source of build output, because paths cannot show which one it is', () => {
    expect(warns([file('dist/x.js', 9, 0), file('src/x.ts', 1, 0)])).toBe(false);
  });

  it('cannot be avoided by burying the change under small edits', () => {
    const areas = [...'abcde'].map((area) => file(`packages/${area}/src/x.ts`, 30, 0));
    const graph = createGraph(areas.map(({ path }) => ({ from: 'app.ts', to: path })));
    const small = Array.from({ length: 40 }, (_, i) => file(`packages/a/src/small${i}.ts`, 1, 0));
    expect(find(analyzePullRequest(pull({ files: [...areas, ...small] }), graph), 'scope').level).toBe('warn');
  });
});

describe('hidden characters', () => {
  const sensitive = (paths: string[], status: 'modified' | 'removed' = 'modified') =>
    find(analyzePullRequest(pull({ files: paths.map((path) => file(path, 1, 0, status)) }), null), 'sensitive');

  it.each(['src/a\tb.ts', 'src/a\u007F.ts', 'src/gpj.\u202Ets', 'src/a\u200B.ts', 'src/a\u2028.ts', 'src/a\uD800.ts'])('warns about %j', (path) => {
    expect(sensitive([path])).toMatchObject({ level: 'warn', evidence: [path] });
  });

  it.each(['src/\u{1F468}\u200D\u{1F4BB}.ts', 'src/\u2764\uFE0F.md', 'docs/\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645.md', 'src/caf\u00E9.ts'])('accepts %j', (path) => {
    expect(sensitive([path]).level).toBe('ok');
  });

  it('still recognises what the file is', () => {
    const signal = sensitive(['.github/work\u200Bflows/deploy.yml', 'src/au\tth/x.ts']);
    expect(signal.detail).toContain('Touches CI workflows or actions, authentication or permissions.');
  });

  it('still expects tests for source with a disguised extension', () => {
    const report = analyzePullRequest(pull({ files: [file('src/pay.t\u200Bs', 300, 0)] }), null);
    expect(find(report, 'tests').level).toBe('warn');
  });

  it('does not warn when the file is being deleted', () => {
    expect(sensitive(['src/a\tb.ts'], 'removed').level).toBe('ok');
  });
});

describe('incomplete file lists', () => {
  const listed = (files: PullRequest['files'], overrides: Partial<PullRequest> = {}) =>
    analyzePullRequest(pull({ files, filesTruncated: true, ...overrides }), null);

  it('always warns, also for drafts, so filler files cannot hide a change', () => {
    const files = Array.from({ length: 1000 }, (_, i) => file(`docs/a${i}.md`, 0, 0, 'renamed'));
    for (const draft of [false, true]) {
      expect(find(listed(files, { draft }), 'size')).toMatchObject({ level: 'warn', title: 'Not every changed file was checked' });
    }
  });

  it('never claims that something is absent from the whole change', () => {
    const { signals } = listed([file('docs/a.md', 1, 0)]);
    for (const { id, title, detail } of signals.filter((signal) => signal.id !== 'description')) {
      expect([id, `${title} ${detail}`]).toEqual([id, expect.stringMatching(/listed/)]);
      expect(`${title}.`).not.toMatch(/^(No sensitive paths|No tests expected|No generated files to check|Scope looks focused)\.$/);
    }
  });

  it('keeps the tests check on', () => {
    const signal = find(listed([file('src/a.ts', 300, 0)]), 'tests');
    expect(signal.level).toBe('warn');
    expect(signal.detail).toContain('among the listed files');
  });

  it('does not accuse build output whose source may be unlisted', () => {
    expect(find(listed([file('dist/a.js')]), 'generated')).toMatchObject({ level: 'ok', title: 'Generated files not checked' });
  });
});

describe('reverts', () => {
  const big = [file('src/pay.ts', 3000, 0)];
  const description = (title: string, body: string) => find(analyzePullRequest(pull({ title, body, files: big }), null), 'description').level;

  it('excuses only the form GitHub writes', () => {
    expect(description('Revert "New engine"', '')).toBe('ok');
    expect(description('Undo engine', 'Reverts acme/app#41')).toBe('ok');
    expect(description('Revert-proof payments', '')).toBe('warn');
    expect(description('Revert the engine', '')).toBe('warn');
  });

  it('keeps every other check on', () => {
    const files = [...big, file('Dockerfile', 1, 0)];
    expect(raised(analyzePullRequest(pull({ title: 'Revert "x"', body: '', files }), null))).toEqual(['tests:warn', 'size:warn', 'sensitive:note']);
  });
});

describe('dependency files', () => {
  const dependency = (...files: PullRequest['files']) => raised(analyzePullRequest(pull({ files }), null));

  it('keeps the note when a manifest changes alone or gains lines', () => {
    expect(dependency(file('package.json', 1, 1))).toEqual(['sensitive:note']);
    expect(dependency(file('package.json', 2, 1), file('package-lock.json', 9, 9))).toEqual(['sensitive:note']);
    expect(dependency(file('package.json', 1, 1), file('package-lock.json', 9, 9))).toEqual([]);
  });
});

describe('wording', () => {
  const detail = (id: Parameters<typeof find>[1], overrides: Partial<PullRequest>) => find(analyzePullRequest(pull(overrides), null), id);

  it('mentions a lockfile only when there is one', () => {
    expect(detail('generated', { files: [file('src/a.snap')] }).detail).toBe('No lockfile or build output was added or edited.');
    expect(detail('generated', { files: [file('package.json'), file('yarn.lock')] }).detail).toContain('No lockfile changed without');
  });

  it('does not call a large change insubstantial', () => {
    expect(detail('scope', { files: [file('src/a.ts', 5000)] }).detail).toBe('Fewer than 3 areas have 10 or more changed source lines.');
  });

  it('says "wait" only for drafts', () => {
    expect(detail('description', { body: '', draft: true }).title).toBe('Description can wait');
    expect(detail('description', { body: '', files: [file('src/a.ts', 1, 1)] }).title).toBe('Description not required');
  });

  it('does not vouch for the description', () => {
    expect(detail('description', { body: 'because reasons' }).detail).toContain('Whether it is accurate is not checked');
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

  it('warns about untested source even when a tested file changes with it', () => {
    const graph = createGraph([{ from: 'tests/util.test.ts', to: 'src/util.ts' }]);
    const report = analyzePullRequest(pull({ files: [file('src/pay.ts', 300, 0), file('src/util.ts', 1, 0)] }), graph);
    expect(find(report, 'tests').level).toBe('warn');
  });

  it('does not count a test file that was only moved', () => {
    const report = analyzePullRequest(pull({ files: [file('src/pay.ts', 300, 0), file('tests/x.test.ts', 0, 0, 'renamed')] }), null);
    expect(find(report, 'tests').level).toBe('warn');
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
