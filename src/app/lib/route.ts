import { isRepoPath } from '../../core/files.ts';
import { parseGitHubInput, type ParsedInput } from '../../core/parseInput.ts';
import type { RepoRef } from '../../core/types.ts';

const ROUTE = /^#\/([^/]{1,100})\/([^/]{1,100})(?:\/(pull|file)\/(.{1,4000}?))?\/?$/;

export interface Route {
  target: ParsedInput;
  /** The file to select, or several guesses at it, best first. */
  files: string[];
}

/** Reads `#/owner/name`, `#/owner/name/pull/12` and `#/owner/name/file/lib/app.js`. Null for anything else. */
export function parseRoute(hash: string): Route | null {
  const [, owner, name, page, rest = ''] = ROUTE.exec(hash) ?? [];
  if (!owner || !name) return null;
  const address = `https://github.com/${owner}/${name}`;
  if (page === 'pull') {
    const target = /^\d+$/.test(rest) ? parseGitHubInput(`${address}/pull/${rest}`) : null;
    return target && { target, files: [] };
  }
  const target = parseGitHubInput(address);
  if (!target || page === undefined) return target && { target, files: [] };
  const file = decode(rest);
  return file !== null && isRepoPath(file) ? { target, files: [file] } : null;
}

/** For text someone typed or pasted. Null when it is not a GitHub address. */
export function parseAddress(text: string): Route | null {
  const target = parseGitHubInput(text);
  if (!target) return null;
  const parts = (target.kind === 'repo' && target.branchAndPath?.split('/')) || [];
  // Branch names may contain slashes, so the path starts after the first, second or a later part.
  const files = parts.slice(1).map((_, index) => parts.slice(index + 1).join('/')).filter(isRepoPath);
  return { target, files };
}

function decode(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

export function formatRoute(target: ParsedInput, file?: string | null): string {
  const repo = `#/${encodeURIComponent(target.ref.owner)}/${encodeURIComponent(target.ref.name)}`;
  if (target.kind === 'pull') return `${repo}/pull/${target.number}`;
  return file == null ? repo : `${repo}/file/${file.split('/').map(encodeURIComponent).join('/')}`;
}

const site = (): string => `${window.location.origin}${window.location.pathname}`;

/** A link to share. It holds the address only, never a token or a key. */
export const fileLink = (ref: RepoRef, file: string): string => `${site()}${formatRoute({ kind: 'repo', ref }, file)}`;

/** Markdown for a README, linking to the repository's city. */
export const badgeFor = (ref: RepoRef): string => `[![View as a city](${new URL('badge.svg', site()).href})](${site()}${formatRoute({ kind: 'repo', ref })})`;

export function sameRepo(a: RepoRef, b: RepoRef): boolean {
  return a.owner.toLowerCase() === b.owner.toLowerCase() && a.name.toLowerCase() === b.name.toLowerCase();
}
