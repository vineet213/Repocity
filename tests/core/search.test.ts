import { describe, expect, it, vi } from 'vitest';
import { searchRepositories } from '../../src/core/github/search.ts';

const item = (login: unknown, name: unknown, extra = {}) => ({ owner: { login }, name, description: 'Text', stargazers_count: 3, ...extra });
const answering = (body: unknown, init?: ResponseInit) => vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), init));

describe('searchRepositories', () => {
  it('keeps valid repositories in GitHub’s order and drops the rest', async () => {
    const fetch = answering({ items: [item('facebook', 'react'), item('../evil', 'x'), item('a', 5), null, item('vuejs', 'core', { description: null, stargazers_count: 'many' })] });
    expect(await searchRepositories('react', { fetch })).toEqual([
      { owner: 'facebook', name: 'react', description: 'Text', stars: 3 },
      { owner: 'vuejs', name: 'core', description: null, stars: 0 },
    ]);
  });

  it('encodes the words, so they cannot change the request', async () => {
    const fetch = answering({ items: [] });
    await searchRepositories('a&per_page=100#x', { fetch });
    const url = new URL(String(fetch.mock.calls[0]?.[0]));
    expect(url.origin + url.pathname).toBe('https://api.github.com/search/repositories');
    expect(url.searchParams.get('q')).toBe('a&per_page=100#x is:public');
    expect(url.searchParams.getAll('per_page')).toEqual(['8']);
  });

  it('asks nothing for blank text, and reports limits and odd answers', async () => {
    const fetch = answering({});
    expect(await searchRepositories('  ', { fetch })).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    await expect(searchRepositories('x', { fetch })).rejects.toMatchObject({ code: 'bad-response' });
    await expect(searchRepositories('x', { fetch: answering({}, { status: 403, headers: { 'x-ratelimit-remaining': '0' } }) })).rejects.toMatchObject({ code: 'rate-limited' });
  });
});
