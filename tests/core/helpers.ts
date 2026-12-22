import type { CitySnapshot, DependencyEdge, FileNode } from '../../src/core/types.ts';

export const SHA = 'a'.repeat(40);

/** Small seeded generator (mulberry32), so that failures can be replayed. */
export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function fileNode(path: string, fields: Partial<FileNode> = {}): FileNode {
  return { path, size: 1000, language: 'TypeScript', changes: 0, lines: 10, exports: [], ...fields };
}

export function edge(from: string, to: string): DependencyEdge {
  return { from, to };
}

export function city(files: FileNode[], edges: DependencyEdge[] = [], coverage: Partial<CitySnapshot['coverage']> = {}): CitySnapshot {
  return {
    schemaVersion: 1,
    meta: {
      owner: 'acme', name: 'app', description: null, defaultBranch: 'main', commitSha: SHA,
      stars: null, source: 'snapshot', fetchedAt: '2026-01-02T03:04:05.000Z',
    },
    files,
    edges,
    coverage: { treeTruncated: false, filesOmitted: 0, sourceFiles: files.length, sourceFilesAnalysed: files.length, commitsSampled: 50, ...coverage },
  };
}
