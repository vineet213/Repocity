import { isObject, parseJson } from '../json.ts';
import { RepoCityError } from '../types.ts';

export interface ClientOptions {
  token?: string | undefined;
  signal?: AbortSignal | undefined;
  fetch?: typeof globalThis.fetch | undefined;
}

export interface GitHubClient {
  /** GET a JSON document from the REST API. Path segments are encoded here. */
  getJson(segments: readonly (string | number)[], query?: Readonly<Record<string, string | number>>): Promise<unknown>;
  /** A file's text at a commit, or null when it is missing, binary or larger than `maxBytes`. Sends no token. */
  getRawFile(owner: string, name: string, sha: string, path: string, maxBytes: number): Promise<string | null>;
  /** API requests left in this window, or null before the first answer. */
  remainingRequests(): number | null;
}

/** GitHub was reached but answered with an error of its own. */
export class GitHubServerError extends RepoCityError {
  constructor(status: number) {
    super('network', `GitHub answered with status ${status}. Try again in a moment.`);
    this.name = 'GitHubServerError';
  }
}

const API_ORIGIN = 'https://api.github.com';
const RAW_ORIGIN = 'https://raw.githubusercontent.com';
const TIMEOUT_MS = 30_000;
const MAX_JSON_BYTES = 40_000_000;
const MAX_ERROR_BYTES = 20_000;

function buildUrl(origin: string, segments: readonly (string | number)[], query: Readonly<Record<string, string | number>> = {}): string {
  const path = segments.map((segment) => encodeURIComponent(segment)).join('/');
  const search = Object.entries(query).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
  return `${origin}/${path}${search ? `?${search}` : ''}`;
}

/** Null when the body is larger than the limit, whatever Content-Length claims. Decoding drops a byte order mark. */
async function readText(response: Response, maxBytes: number): Promise<string | null> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    length += value.byteLength;
    if (length > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

function readCount(value: string | null): number | null {
  return value !== null && /^\d{1,12}$/.test(value) ? Number(value) : null;
}

function retryTime(headers: Headers): Date | null {
  const seconds = readCount(headers.get('retry-after'));
  if (seconds !== null) return new Date(Date.now() + seconds * 1000);
  const reset = readCount(headers.get('x-ratelimit-reset'));
  return reset === null ? null : new Date(reset * 1000);
}

async function toError(response: Response, hasToken: boolean): Promise<RepoCityError> {
  const { status, headers } = response;
  if (status === 401) return new RepoCityError('unauthorized', 'GitHub did not accept the token. It may have expired or been revoked.');
  if (status === 404 || status === 451) {
    return new RepoCityError('not-found', 'GitHub has no public repository or pull request at that address.');
  }
  if (status === 409) return new RepoCityError('empty-repository', 'This repository has no commits yet.');
  if (status === 403 || status === 429) {
    const json = parseJson(await readText(response, MAX_ERROR_BYTES).catch(() => null) ?? '');
    const message = isObject(json) && typeof json['message'] === 'string' ? json['message'] : '';
    const isRateLimit =
      status === 429 || headers.has('retry-after') || headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(message);
    if (isRateLimit) {
      const advice = hasToken ? '' : ' Adding a token raises the limit.';
      return new RepoCityError('rate-limited', `GitHub's request limit has been reached.${advice}`, retryTime(headers));
    }
    return new RepoCityError('unauthorized', 'GitHub refused access to this repository.');
  }
  return new GitHubServerError(status);
}

export function createClient({ token: rawToken, signal, fetch: fetchOption }: ClientOptions): GitHubClient {
  const token = rawToken?.trim() ?? '';
  // Installation tokens, including the Action's GITHUB_TOKEN, are about 520 characters and vary.
  if (!/^[\w.-]{0,4096}$/.test(token)) {
    throw new RepoCityError('unauthorized', 'The token contains characters that GitHub tokens never have.');
  }
  // Browsers reject a fetch that is called as a method of another object.
  const doFetch = fetchOption ?? globalThis.fetch.bind(globalThis);
  let remaining: number | null = null;

  /**
   * Runs a request including its body. The original error is dropped on purpose: runtimes
   * may quote request headers in it.
   */
  const request = async <T>(url: string, headers: Record<string, string>, read: (response: Response) => Promise<T>): Promise<T> => {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    try {
      signal?.throwIfAborted();
      const response = await doFetch(url, {
        headers,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      return await read(response);
    } catch (error) {
      if (signal?.aborted) throw new RepoCityError('aborted', 'Loading was cancelled.');
      if (error instanceof RepoCityError) throw error;
      throw new RepoCityError('network', timeout.aborted ? 'GitHub took too long to answer.' : 'Could not reach GitHub. Check the connection and try again.');
    }
  };

  return {
    remainingRequests: () => remaining,

    getJson(segments, query) {
      const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      return request(buildUrl(API_ORIGIN, segments, query), headers, async (response) => {
        remaining = readCount(response.headers.get('x-ratelimit-remaining')) ?? remaining;
        if (!response.ok) throw await toError(response, token !== '');
        const json = parseJson(await readText(response, MAX_JSON_BYTES) ?? '');
        if (json === undefined) throw new RepoCityError('bad-response', 'GitHub sent a response that could not be read.');
        return json;
      });
    },

    getRawFile(owner, name, sha, path, maxBytes) {
      const url = buildUrl(RAW_ORIGIN, [owner, name, sha, ...path.split('/')]);
      return request(url, {}, async (response) => {
        if (response.status === 404) return null;
        if (!response.ok) throw await toError(response, false);
        const text = await readText(response, maxBytes);
        return text?.includes('\0') ? null : text;
      });
    },
  };
}
