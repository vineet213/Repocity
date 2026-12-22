import { parseGitHubInput, type ParsedInput } from '../../core/parseInput.ts';

const ROUTE = /^#\/([^/]{1,100})\/([^/]{1,100})(?:\/pull\/([1-9]\d{0,8}))?$/;

/** Reads `#/owner/name` or `#/owner/name/pull/12`. Null for anything else. */
export function parseRoute(hash: string): ParsedInput | null {
  const match = ROUTE.exec(hash);
  if (!match) return null;
  const [, owner, name, pull] = match;
  const address = `https://github.com/${owner}/${name}`;
  return parseGitHubInput(pull ? `${address}/pull/${pull}` : address);
}

export function formatRoute(target: ParsedInput): string {
  const repo = `#/${encodeURIComponent(target.ref.owner)}/${encodeURIComponent(target.ref.name)}`;
  return target.kind === 'pull' ? `${repo}/pull/${target.number}` : repo;
}

export function sameRepo(a: { owner: string; name: string }, b: { owner: string; name: string }): boolean {
  return a.owner.toLowerCase() === b.owner.toLowerCase() && a.name.toLowerCase() === b.name.toLowerCase();
}
