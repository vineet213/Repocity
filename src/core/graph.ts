import type { DependencyEdge } from './types.ts';
export interface DependencyGraph {
  importsOf(path: string): readonly string[];
  importedBy(path: string): readonly string[];
  /** Breadth-first dependents of the given files, excluding the files themselves. */
  dependents(paths: readonly string[]): { path: string; distance: number }[];
}
export function createGraph(_edges: readonly DependencyEdge[]): DependencyGraph { throw new Error('not implemented'); }
