import type { RepoRef } from './types.ts';
export type ParsedInput = { kind: 'repo'; ref: RepoRef } | { kind: 'pull'; ref: RepoRef; number: number };
/** Accepts owner/name, github.com URLs (repo, tree, blob) and pull request URLs. Null when invalid. */
export function parseGitHubInput(_input: string): ParsedInput | null { throw new Error('not implemented'); }
