import type { RepoRef } from './types.ts';

export type ParsedInput = { kind: 'repo'; ref: RepoRef } | { kind: 'pull'; ref: RepoRef; number: number };

const MAX_INPUT_LENGTH = 2000;
const GITHUB_URL = /^(?:https?:\/\/)?(?:www\.)?github\.com\//i;
const OWNER = /^[a-z\d](?:-?[a-z\d]){0,38}$/i;
const REPO_NAME = /^[\w.-]{1,100}$/;
const COMMIT_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const PULL_NUMBER = /^[1-9]\d{0,8}$/;

/** First path segments that github.com uses for its own pages, so they can never be an owner. */
const RESERVED_OWNERS = new Set([
  'about', 'apps', 'collections', 'explore', 'features', 'login', 'marketplace', 'notifications',
  'orgs', 'search', 'settings', 'sponsors', 'topics', 'trending', 'users',
]);

export function isRepoRef({ owner, name }: RepoRef): boolean {
  return (
    OWNER.test(owner) && owner.length <= 39 && !RESERVED_OWNERS.has(owner.toLowerCase()) &&
    REPO_NAME.test(name) && name !== '.' && name !== '..' && !/\.git$/i.test(name)
  );
}

export function isCommitSha(value: string): boolean {
  return COMMIT_SHA.test(value);
}

export function isPullNumber(value: number): boolean {
  return PULL_NUMBER.test(String(value));
}

/** Accepts owner/name, github.com URLs (repo, tree, blob) and pull request URLs. Null when invalid. */
export function parseGitHubInput(input: string): ParsedInput | null {
  const text = input.trim();
  if (text.length > MAX_INPUT_LENGTH || /[\s\\]/.test(text)) return null;

  // Parsed by hand because `new URL` silently resolves '..' and strips control characters.
  const isUrl = GITHUB_URL.test(text);
  const path = isUrl ? text.replace(GITHUB_URL, '').replace(/[?#].*$/, '') : text;
  const segments = path.replace(/\/$/, '').split('/');
  if (segments.some((segment) => /^(?:\.|%2e){1,2}$/i.test(segment))) return null;

  const [owner = '', rawName = '', page, pull = ''] = segments;
  if (!isUrl && segments.length !== 2) return null;
  const ref = { owner, name: rawName.replace(/\.git$/i, '') };
  if (!isRepoRef(ref)) return null;

  if (page !== 'pull') return { kind: 'repo', ref };
  return PULL_NUMBER.test(pull) ? { kind: 'pull', ref, number: Number(pull) } : null;
}
