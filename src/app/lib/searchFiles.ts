import { baseName } from './format.ts';

/** Every word must appear in the path. Matches in the file name come first, then shorter paths. */
export function searchFiles(paths: readonly string[], query: string): string[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...paths];
  const score = (path: string): number => {
    const name = baseName(path).toLowerCase();
    if (words.some((word) => name.startsWith(word))) return 0;
    return words.some((word) => name.includes(word)) ? 1 : 2;
  };
  return paths
    .filter((path) => {
      const lower = path.toLowerCase();
      return words.every((word) => lower.includes(word));
    })
    .map((path) => ({ path, score: score(path) }))
    .sort((a, b) => a.score - b.score || a.path.length - b.path.length || (a.path < b.path ? -1 : 1))
    .map(({ path }) => path);
}
