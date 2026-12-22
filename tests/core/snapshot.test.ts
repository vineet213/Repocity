import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSnapshot } from '../../src/core/snapshot.ts';
import { city, edge, fileNode } from './helpers.ts';

const valid = () => city([fileNode('a.ts'), fileNode('b.ts')], [edge('a.ts', 'b.ts')]);

describe('parseSnapshot', () => {
  it('returns an equal copy without unknown fields', () => {
    expect(parseSnapshot(JSON.parse(JSON.stringify({ ...valid(), extra: 1 })))).toEqual(valid());
  });

  it('accepts files with and without the day they were added', () => {
    const dated = { ...valid(), files: [fileNode('a.ts', { addedOn: '2024-02-29' }), fileNode('b.ts')] };
    expect(parseSnapshot(dated)).toEqual(dated);
    expect(parseSnapshot(dated).files[1]).not.toHaveProperty('addedOn');
  });

  it.each(['2023-02-29', '2024-02-30', '2024-13-01', '2024-00-10', '2024-1-1', '24-01-01', '2024-01-01T00:00:00Z', '', null, 20240101])(
    'rejects %j as the day a file was added',
    (addedOn) => {
      const snapshot = { ...valid(), files: [{ ...fileNode('a.ts'), addedOn }, fileNode('b.ts')] };
      expect(() => parseSnapshot(snapshot)).toThrowError(expect.objectContaining({ code: 'bad-response', message: expect.stringContaining('files[0].addedOn') }));
    },
  );

  const broken: Record<string, (snapshot: ReturnType<typeof valid>) => unknown> = {
    'another schema version': (s) => ({ ...s, schemaVersion: 2 }),
    'a path that climbs out': (s) => ({ ...s, files: [fileNode('../a.ts')], edges: [] }),
    'an absolute path': (s) => ({ ...s, files: [fileNode('/a.ts')], edges: [] }),
    'duplicate paths': (s) => ({ ...s, files: [fileNode('a.ts'), fileNode('a.ts')], edges: [] }),
    'a control character in a path': (s) => ({ ...s, files: [fileNode('a\tb.ts')], edges: [] }),
    'half a surrogate pair in a path': (s) => ({ ...s, files: [fileNode('\ud800.ts')], edges: [] }),
    'a path over 64 levels': (s) => ({ ...s, files: [fileNode(`${'a/'.repeat(64)}b.ts`)], edges: [] }),
    'a path over 1,024 characters': (s) => ({ ...s, files: [fileNode('a'.repeat(1025))], edges: [] }),
    'an overlong description': (s) => ({ ...s, meta: { ...s.meta, description: 'x'.repeat(1001) } }),
    'an overlong export name': (s) => ({ ...s, files: [fileNode('a.ts', { exports: ['x'.repeat(101)] })], edges: [] }),
    'too many edges': (s) => ({ ...s, edges: Array<unknown>(200_001).fill(edge('a.ts', 'b.ts')) }),
    'a negative size': (s) => ({ ...s, files: [fileNode('a.ts', { size: -1 })], edges: [] }),
    'an edge to an unknown file': (s) => ({ ...s, edges: [edge('a.ts', 'c.ts')] }),
    'an edge to itself': (s) => ({ ...s, edges: [edge('a.ts', 'a.ts')] }),
    'too many exports': (s) => ({ ...s, files: [fileNode('a.ts', { exports: Array<string>(41).fill('x') })], edges: [] }),
    'too many files': (s) => ({ ...s, files: Array.from({ length: 6000 }, (_, index) => fileNode(`${index}.ts`)), edges: [] }),
    'a bad commit': (s) => ({ ...s, meta: { ...s.meta, commitSha: 'main' } }),
    'a bad owner': (s) => ({ ...s, meta: { ...s.meta, owner: 'a/b' } }),
    'a bad date': (s) => ({ ...s, meta: { ...s.meta, fetchedAt: 'yesterday' } }),
    'more files analysed than exist': (s) => ({ ...s, coverage: { ...s.coverage, sourceFilesAnalysed: 99 } }),
    'missing coverage': (s) => ({ ...s, coverage: undefined }),
    null: () => null,
    'a list': () => [],
  };
  it.each(Object.entries(broken))('rejects %s', (_label, breakIt) => {
    expect(() => parseSnapshot(breakIt(valid()))).toThrowError(expect.objectContaining({ code: 'bad-response' }));
  });
});

describe('published snapshots', () => {
  const directory = new URL('../../public/snapshots/', import.meta.url);
  const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, directory), 'utf8'));
  const index = read('index.json') as { file: string; owner: string; name: string; description: string | null; files: number }[];

  it.each(index)('$file is valid, matches the index and stays small', ({ file, owner, name, description, files }) => {
    const snapshot = parseSnapshot(read(file));
    expect(snapshot.meta).toMatchObject({ owner, name, description, source: 'snapshot' });
    expect(snapshot.files).toHaveLength(files);
    expect(snapshot.edges.length).toBeGreaterThan(50);
    expect(readFileSync(new URL(file, directory)).byteLength).toBeLessThan(600_000);
  });
});
