import { compareText } from './text.ts';
import type { DependencyEdge } from './types.ts';

export interface DependencyGraph {
  importsOf(path: string): readonly string[];
  importedBy(path: string): readonly string[];
  /** Breadth-first dependents of the given files, excluding the files themselves. */
  dependents(paths: readonly string[]): { path: string; distance: number }[];
}

type Adjacency = ReadonlyMap<string, readonly string[]>;

function index(edges: readonly DependencyEdge[], key: 'from' | 'to', value: 'from' | 'to'): Adjacency {
  const sets = new Map<string, Set<string>>();
  for (const edge of edges) {
    if (edge.from === edge.to) continue;
    const existing = sets.get(edge[key]);
    if (existing) existing.add(edge[value]);
    else sets.set(edge[key], new Set([edge[value]]));
  }
  return new Map([...sets].map(([path, neighbours]) => [path, [...neighbours].sort(compareText)]));
}

/** Everything reachable from `starts`, nearest first, without the starts. */
export function walk(
  starts: readonly string[],
  next: (path: string) => readonly string[],
): { path: string; distance: number }[] {
  const seen = new Set(starts);
  const queue = [...seen].map((path) => ({ path, distance: 0 }));
  const startCount = queue.length;
  // Array iteration picks up items pushed during the loop.
  for (const { path, distance } of queue) {
    for (const neighbour of next(path)) {
      if (seen.has(neighbour)) continue;
      seen.add(neighbour);
      queue.push({ path: neighbour, distance: distance + 1 });
    }
  }
  return queue.slice(startCount);
}

export function createGraph(edges: readonly DependencyEdge[]): DependencyGraph {
  const imports = index(edges, 'from', 'to');
  const importers = index(edges, 'to', 'from');
  const importedBy = (path: string): readonly string[] => importers.get(path) ?? [];
  return {
    importsOf: (path) => imports.get(path) ?? [],
    importedBy,
    dependents: (paths) => walk(paths, importedBy),
  };
}
