import { parseGitHubInput } from '../../core/parseInput.ts';
import type { RepoRef } from '../../core/types.ts';
import { sameRepo } from './route.ts';

const STORAGE_KEY = 'repocity-recent';
const MAX_RECENT = 3;

/** The last repositories opened through the search box, newest first. Kept in this browser only. */
export function readRecent(): RepoRef[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    return stored.slice(0, MAX_RECENT).flatMap((entry: unknown) => {
      const parsed = typeof entry === 'string' ? parseGitHubInput(entry) : null;
      return parsed?.kind === 'repo' ? [parsed.ref] : [];
    });
  } catch {
    return [];
  }
}

export function addRecent(ref: RepoRef): void {
  const names = [ref, ...readRecent().filter((other) => !sameRepo(other, ref))].slice(0, MAX_RECENT).map(({ owner, name }) => `${owner}/${name}`);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(names));
  } catch {
    // Storage can be blocked. The list is only a convenience.
  }
}

export function clearRecent(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing was stored then either.
  }
}
