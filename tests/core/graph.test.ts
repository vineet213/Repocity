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
    expect(stop('hubs')?.body).toContain('src/core.ts is imported by 6 files.');
    expect(stop('hotspots')?.body).toContain('src/core.ts changed in 7 of the last 50 sampled commits.');
    expect(tour.flatMap(({ focus }) => focus).filter((path) => /vendor|generated|lock/.test(path))).toEqual([]);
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
