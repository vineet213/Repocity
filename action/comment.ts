import { REPORT_MARKER } from '../src/core/pr/markdown.ts';
import type { RepoRef } from '../src/core/types.ts';

const API = 'https://api.github.com';
const REQUEST_TIMEOUT_MS = 30_000;
const COMMENTS_PER_PAGE = 100;
const MAX_COMMENT_PAGES = 30;
/** Author of comments made with the default workflow token. */
const WORKFLOW_BOT = 'github-actions[bot]';

export class GitHubRequestError extends Error {
  /** The token lacks permission. GitHub also uses 403 for rate limits, which this excludes. */
  readonly isForbidden: boolean;
  constructor({ status, headers }: Response, action: string) {
    super(`GitHub answered ${status} when RepoCity tried to ${action}.`);
    this.name = 'GitHubRequestError';
    this.isForbidden = status === 403 && !headers.has('retry-after') && headers.get('x-ratelimit-remaining') !== '0';
  }
}

export interface CommentTarget {
  token: string;
  repository: RepoRef;
  number: number;
  fetch: typeof globalThis.fetch;
}

interface ExistingComment { id: number; body: string; author: string }

async function request(target: CommentTarget, action: string, path: string, method: 'GET' | 'POST' | 'PATCH' = 'GET', body?: string): Promise<unknown> {
  const response = await target.fetch(`${API}${path}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${target.token}`,
      'user-agent': 'repocity-action',
      'x-github-api-version': '2022-11-28',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify({ body }) }),
    // A redirect could carry the token to another host.
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new GitHubRequestError(response, action);
  return response.json();
}

function parseComment(value: unknown): ExistingComment | null {
  if (typeof value !== 'object' || value === null) return null;
  const { id, body, user } = value as { id?: unknown; body?: unknown; user?: { login?: unknown } | null };
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || typeof body !== 'string' || typeof user?.login !== 'string') return null;
  return { id, body, author: user.login };
}

/** Workflow tokens cannot read /user. A personal token can, and then comments as its owner. */
async function ownLogin(target: CommentTarget): Promise<string> {
  try {
    const user = await request(target, 'identify itself', '/user');
    const login = typeof user === 'object' && user !== null ? (user as { login?: unknown }).login : undefined;
    return typeof login === 'string' ? login : WORKFLOW_BOT;
  } catch (error) {
    if (error instanceof GitHubRequestError && error.isForbidden) return WORKFLOW_BOT;
    throw error;
  }
}

/** Matches the author as well as the marker: anybody can post a comment that contains the marker. */
async function findOwnComment(target: CommentTarget, commentsPath: string): Promise<ExistingComment | null> {
  const author = await ownLogin(target);
  for (let page = 1; page <= MAX_COMMENT_PAGES; page += 1) {
    const listed = await request(target, 'list comments', `${commentsPath}?per_page=${COMMENTS_PER_PAGE}&page=${page}`);
    if (!Array.isArray(listed)) throw new Error('GitHub returned an unexpected comment list.');
    const own = listed.map(parseComment).find((comment) => comment?.author === author && comment.body.startsWith(REPORT_MARKER));
    if (own) return own;
    if (listed.length < COMMENTS_PER_PAGE) return null;
  }
  // Creating one now could add a duplicate on every push.
  throw new Error('This pull request has too many comments to find the previous report.');
}

export type CommentResult = 'created' | 'updated' | 'unchanged';

export async function upsertComment(target: CommentTarget, body: string): Promise<CommentResult> {
  const issues = `/repos/${encodeURIComponent(target.repository.owner)}/${encodeURIComponent(target.repository.name)}/issues`;
  const commentsPath = `${issues}/${target.number}/comments`;
  const existing = await findOwnComment(target, commentsPath);
  if (!existing) {
    await request(target, 'create its comment', commentsPath, 'POST', body);
    return 'created';
  }
  // GitHub trims trailing whitespace from stored comments.
  if (existing.body.trimEnd() === body.trimEnd()) return 'unchanged';
  await request(target, 'update its comment', `${issues}/comments/${existing.id}`, 'PATCH', body);
  return 'updated';
}
