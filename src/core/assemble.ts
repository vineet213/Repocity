import { extractDependencies } from './dependencies.ts';
import { hasReadableImports, isIncidental, isRepoPath, isSupport, isTest, languageOf } from './files.ts';
import { isScriptConfig } from './lang/resolveScript.ts';
import { selectCityFiles } from './layout.ts';
import { compareText } from './text.ts';
import type { CitySnapshot, FileNode, RepoMeta } from './types.ts';

export interface SourceEntry { path: string; size: number }

export interface CityInput {
  meta: RepoMeta;
  /** Every regular file in the commit. */
  entries: readonly SourceEntry[];
  treeTruncated: boolean;
  /** Contents of the files that were read. */
  sources: ReadonlyMap<string, string>;
  /** Commits touching each path. */
  changes: ReadonlyMap<string, number>;
  commitsSampled: number;
  /** Day (YYYY-MM-DD) each path first appeared, when the whole history is at hand. */
  firstDays?: ReadonlyMap<string, string>;
}

export const MAX_SOURCE_BYTES = 300_000;
const MAX_CONFIG_FILES = 40;

/**
 * Chooses which files to read: import configuration, then product code before tests and examples.
 * Often-changed and larger files come first, because that is where the interesting imports are.
 */
export function selectSources<T extends SourceEntry>(entries: readonly T[], changes: ReadonlyMap<string, number>, limit: number): T[] {
  const readable = entries.filter(({ path, size }) => size > 0 && size <= MAX_SOURCE_BYTES && isRepoPath(path));
  const depthOf = (path: string): number => path.split('/').length;
  const configs = readable
    .filter(({ path }) => isScriptConfig(path))
    .sort((a, b) => depthOf(a.path) - depthOf(b.path) || compareText(a.path, b.path))
    .slice(0, MAX_CONFIG_FILES);

  const rank = (path: string): number => (isIncidental(path) ? 3 : isTest(path) ? 2 : isSupport(path) ? 1 : 0);
  const code = selectCityFiles(readable)
    .filter(({ path }) => hasReadableImports(path))
    .map((entry) => ({ entry, rank: rank(entry.path), changes: changes.get(entry.path) ?? 0 }))
    .sort((a, b) => a.rank - b.rank || b.changes - a.changes || b.entry.size - a.entry.size || compareText(a.entry.path, b.entry.path))
    .map(({ entry }) => entry);
  return [...configs, ...code].slice(0, limit);
}

function countLines(source: string): number {
  if (source === '') return 0;
  let lines = source.endsWith('\n') ? 0 : 1;
  for (let at = source.indexOf('\n'); at >= 0; at = source.indexOf('\n', at + 1)) lines += 1;
  return lines;
}

export function assembleCity(input: CityInput): CitySnapshot {
  const entries = input.entries.filter(({ path }) => isRepoPath(path));
  const kept = selectCityFiles(entries);
  // Empty files, such as most __init__.py, need no request to know what is in them.
  const sources = new Map(input.sources);
  for (const { path, size } of entries) if (size === 0) sources.set(path, '');
  const keptPaths = new Set(kept.map(({ path }) => path));
  const { edges, exports, skipped } = extractDependencies({ paths: new Set(entries.map(({ path }) => path)), sources });

  const files = kept.map(({ path, size }): FileNode => {
    const source = skipped.has(path) ? undefined : sources.get(path);
    const addedOn = input.firstDays?.get(path);
    return {
      path,
      size,
      language: languageOf(path),
      changes: input.changes.get(path) ?? 0,
      lines: source === undefined ? null : countLines(source),
      ...(addedOn === undefined ? {} : { addedOn }),
      exports: exports.get(path) ?? [],
    };
  });
  const readable = files.filter(({ path }) => hasReadableImports(path));
  return {
    schemaVersion: 1,
    meta: input.meta,
    files,
    edges: edges.filter(({ from, to }) => keptPaths.has(from) && keptPaths.has(to)),
    coverage: {
      treeTruncated: input.treeTruncated,
      filesOmitted: input.entries.length - files.length,
      sourceFiles: readable.length,
      sourceFilesAnalysed: readable.filter(({ lines }) => lines !== null).length,
      commitsSampled: input.commitsSampled,
    },
  };
}
