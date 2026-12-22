import { describe, expect, it } from 'vitest';
import { explainFile } from '../../src/core/explain.ts';
import { createGraph } from '../../src/core/graph.ts';
import { buildTour } from '../../src/core/tour.ts';
import { city, edge, fileNode } from './helpers.ts';

describe('createGraph', () => {
  const graph = createGraph([edge('b', 'a'), edge('c', 'b'), edge('d', 'c'), edge('d', 'a'), edge('a', 'd'), edge('b', 'a'), edge('a', 'a')]);

  it('lists direct neighbours once, in order', () => {
    expect(graph.importedBy('a')).toEqual(['b', 'd']);
    expect(graph.importsOf('d')).toEqual(['a', 'c']);
    expect(graph.importsOf('missing')).toEqual([]);
  });

  it('walks dependents nearest first and stops at cycles', () => {
    expect(graph.dependents(['a'])).toEqual([{ path: 'b', distance: 1 }, { path: 'd', distance: 1 }, { path: 'c', distance: 2 }]);
  });

  it('never reports the starting files', () => {
    expect(graph.dependents(['a', 'b']).map(({ path }) => path)).toEqual(['d', 'c']);
  });
});

describe('explainFile', () => {
  const files = [
    fileNode('src/router.ts', { exports: ['Router'], changes: 3 }), fileNode('src/app.ts', { exports: ['default', 'a', 'b', 'c', 'd'] }),
    fileNode('src/main.ts'), fileNode('src/router.test.ts'), fileNode('README.md', { language: 'Markdown', lines: null, size: 2048 }),
    fileNode('src/unread.ts', { lines: null }),
  ];
  const edges = [edge('src/app.ts', 'src/router.ts'), edge('src/main.ts', 'src/app.ts'), edge('src/router.test.ts', 'src/router.ts')];
  const snapshot = city(files, edges, { sourceFiles: 5, sourceFilesAnalysed: 4 });
  const explain = (path: string) => explainFile(snapshot, createGraph(edges), path);

  it('summarises exports and importers with correct plurals', () => {
    expect(explain('src/router.ts')?.summary).toBe('src/router.ts exports Router and is imported by 2 files.');
    expect(explain('src/app.ts')?.summary).toBe('src/app.ts exports a default export, a, b and 2 more names, and is imported by 1 file.');
    expect(explain('src/main.ts')?.summary).toBe('src/main.ts imports 1 file from this repository.');
    expect(explain('README.md')?.summary).toBe('README.md is a Markdown file of 2.0 KB.');
  });

  it('says when a file was not read instead of guessing', () => {
    expect(explain('src/unread.ts')?.summary).toContain('was not read');
    expect(explain('src/main.ts')?.facts.map(({ text }) => text)).toContain('None of the 4 files read imports it.');
  });

  it.each([
    ['page.html', 'HTML', 'an HTML file'], ['x.erl', 'Erlang', 'an Erlang file'], ['x.r', 'R', 'an R file'],
    ['x.yml', 'YAML', 'a YAML file'], ['x.rs', 'Rust', 'a Rust file'], ['LICENSE', 'Other', 'is a file'],
  ])('uses the right article for %s', (path, language, expected) => {
    const file = city([fileNode(path, { language, lines: null })]);
    expect(explainFile(file, createGraph([]), path)?.summary).toContain(expected);
  });

  it('mentions export * with and without named exports', () => {
    const files = [fileNode('a.ts', { exports: ['*', 'x', 'y'] }), fileNode('b.ts', { exports: ['*'] })];
    const links = [edge('b.ts', 'a.ts')];
    const summary = (path: string) => explainFile(city(files, links), createGraph(links), path)?.summary;
    expect(summary('a.ts')).toBe('a.ts exports x and y, re-exports other modules with export *, and is imported by 1 file.');
    expect(summary('b.ts')).toBe('b.ts re-exports other modules with export * and imports 1 file from this repository.');
  });

  it('says "has a default export" when there is nothing else to name', () => {
    const file = city([fileNode('a.ts', { exports: ['default'] })]);
    expect(explainFile(file, createGraph([]), 'a.ts')?.summary).toBe('a.ts has a default export.');
  });

  it('does not repeat the summary in the facts', () => {
    const texts = (path: string) => explain(path)?.facts.map(({ text }) => text).join(' ') ?? '';
    expect(texts('src/main.ts')).not.toContain('Imports 1 file');
    expect(texts('src/app.ts')).toContain('Imports 1 file');
  });

  it('counts indirect dependents and backs each fact with files in the city', () => {
    const explanation = explain('src/router.ts');
    expect(explanation?.reach).toBe(3);
    expect(explanation?.facts.find(({ text }) => text.includes('indirect'))?.evidence).toContain('src/main.ts');
    const known = new Set(files.map(({ path }) => path));
    for (const fact of explanation?.facts ?? []) {
      expect(fact.evidence.length).toBeGreaterThan(0);
      expect(fact.evidence.every((path) => known.has(path))).toBe(true);
    }
  });

  it('returns null for an unknown file', () => {
    expect(explain('nope.ts')).toBeNull();
  });
});

describe('buildTour', () => {
  const users = Array.from({ length: 5 }, (_, index) => `src/user${index}.ts`);
  const files = [
    fileNode('src/index.ts'), fileNode('src/core.ts', { size: 9000, changes: 7 }), ...users.map((path) => fileNode(path, { changes: 1 })),
    fileNode('test/core.test.ts', { changes: 9 }), fileNode('package-lock.json', { changes: 50, size: 1e6, language: 'JSON' }),
    fileNode('vendor/lib.js', { changes: 40, size: 1e6 }), fileNode('src/api.generated.ts', { changes: 40, size: 1e6 }),
  ];
  const edges = [
    ...users.flatMap((path) => [edge(path, 'src/core.ts'), edge(path, 'vendor/lib.js'), edge('src/index.ts', path)]),
    edge('src/index.ts', 'vendor/lib.js'), edge('test/core.test.ts', 'src/core.ts'),
  ];
  const tour = buildTour(city(files, edges), createGraph(edges));
  const stop = (id: string) => tour.find((candidate) => candidate.id === id);

  it('has 4 to 7 stops with unique ids that point at real files', () => {
    expect(tour.length).toBeGreaterThanOrEqual(4);
    expect(tour.length).toBeLessThanOrEqual(7);
    expect(new Set(tour.map(({ id }) => id)).size).toBe(tour.length);
    const known = new Set(files.map(({ path }) => path));
    for (const { focus } of tour) expect(focus.every((path) => known.has(path))).toBe(true);
  });

  it('picks the evident entry point, hub and hotspot, never vendored or generated files', () => {
    expect(stop('entry-points')?.focus).toEqual(['src/index.ts']);
    expect(stop('hubs')?.body).toContain('Among product code, src/core.ts is imported by the most files: 6.');
    expect(stop('hotspots')?.body).toContain('Among product code, src/core.ts changed most often: in 7 of the last 50 sampled commits.');
    expect(tour.flatMap(({ focus }) => focus).filter((path) => /vendor|generated|lock/.test(path))).toEqual([]);
  });

  it('counts folders that hold only other folders', () => {
    const nested = city([fileNode('a/b/c/x.ts'), fileNode('a/b/d/y.ts'), fileNode('z.ts')]);
    expect(buildTour(nested, createGraph([]))[0]?.body).toContain('3 files in 4 directories.');
  });

  it('shows a file with the widest reach only when the hubs stop does not', () => {
    expect(stop('reach')).toBeUndefined();
    const deeper = [...edges, edge('src/core.ts', 'src/base.ts'), edge('src/core.ts', 'src/base2.ts'), edge('src/base.ts', 'src/base2.ts')];
    const deeperFiles = [...files, fileNode('src/base.ts'), fileNode('src/base2.ts'), ...['h1', 'h2'].map((name) => fileNode(`src/${name}.ts`))];
    const hubs = ['h1', 'h2'].flatMap((name) => users.slice(0, 3).map((user) => edge(user, `src/${name}.ts`)));
    const reach = buildTour(city(deeperFiles, [...deeper, ...hubs]), createGraph([...deeper, ...hubs])).find(({ id }) => id === 'reach');
    expect(reach?.body).toBe('src/base2.ts is imported directly by 2 files. Counting indirect imports, 9 files depend on it. No other product code has more.');
  });

  it('looks past src folders and playgrounds for the entry point of a monorepo', () => {
    const paths = ['packages/app/src/index.ts', 'packages/app/src/a.ts', 'packages/app/src/b.ts', 'packages/app/index.js', 'playground/main.ts'];
    const links = [
      edge('packages/app/src/index.ts', 'packages/app/src/a.ts'), edge('packages/app/src/index.ts', 'packages/app/src/b.ts'),
      edge('packages/app/index.js', 'packages/app/src/a.ts'), edge('playground/main.ts', 'packages/app/src/index.ts'),
    ];
    const entry = buildTour(city(paths.map((path) => fileNode(path)), links), createGraph(links)).find(({ id }) => id === 'entry-points');
    expect(entry?.focus).toEqual(['packages/app/src/index.ts', 'packages/app/index.js']);
  });

  it('skips stops without evidence', () => {
    const bare = city([fileNode('README.md', { language: 'Markdown' })], [], { commitsSampled: 0, sourceFiles: 0, sourceFilesAnalysed: 0 });
    expect(buildTour(bare, createGraph([])).map(({ id }) => id)).toEqual(['overview']);
  });

  it('does not present a partial city as the whole repository', () => {
    const partial = buildTour(city(files, edges, { filesOmitted: 12 }), createGraph(edges));
    expect(partial[0]?.body).toContain('not the whole repository');
  });
});
