import { replaceLoneSurrogates } from '../files.ts';
import { isCount, isObject } from '../json.ts';
import { isRepoRef } from '../parseInput.ts';
import { RepoCityError, type RepoRef } from '../types.ts';
import { createClient, type ClientOptions } from './client.ts';

export interface FoundRepository extends RepoRef { description: string | null; stars: number }

const MAX_RESULTS = 8;
/** GitHub refuses longer queries. */
const MAX_QUERY_LENGTH = 200;

/** With fewer matches by name than this, the word may be somebody's account. */
const FEW_RESULTS = 3;
const OWNER = /^[a-z\d](?:[a-z\d-]{0,38})$/i;

/**
 * Public repositories that match, best first. "owner/part" looks through one account, and a single
 * word that names few repositories is tried as an account too.
 * GitHub counts these requests apart from loading: 10 a minute without a token.
 */
export async function searchRepositories(query: string, options: ClientOptions = {}): Promise<FoundRepository[]> {
  const words = query.trim().slice(0, MAX_QUERY_LENGTH);
  if (!words) return [];
  const [owner = '', part] = words.split('/', 2);
  if (part !== undefined) return OWNER.test(owner) ? request(`${part} user:${owner}`, options) : [];

  const named = await request(words, options);
  if (named.length >= FEW_RESULTS || !OWNER.test(words)) return named;
  // GitHub answers with an error when no such account exists.
  const owned = await request(`user:${words}`, options).catch((): FoundRepository[] => []);
  options.signal?.throwIfAborted();
  const known = new Set(named.map(({ owner: login, name }) => `${login}/${name}`));
  return [...named, ...owned.filter(({ owner: login, name }) => !known.has(`${login}/${name}`))].slice(0, MAX_RESULTS);
}

async function request(query: string, options: ClientOptions): Promise<FoundRepository[]> {
  const json = await createClient(options).getJson(['search', 'repositories'], { q: `${query} is:public`, per_page: MAX_RESULTS });
  if (!isObject(json) || !Array.isArray(json['items'])) throw new RepoCityError('bad-response', 'GitHub sent an unexpected answer for the search.');
  return json['items'].slice(0, MAX_RESULTS).flatMap((item: unknown): FoundRepository[] => {
    if (!isObject(item) || !isObject(item['owner'])) return [];
    const { name, description, stargazers_count: stars } = item;
    const ref = { owner: item['owner']['login'], name };
    if (typeof ref.owner !== 'string' || typeof ref.name !== 'string') return [];
    const found = { owner: ref.owner, name: ref.name };
    if (!isRepoRef(found)) return [];
    return [{
      ...found,
      description: typeof description === 'string' ? replaceLoneSurrogates(description.slice(0, 300)) : null,
      stars: isCount(stars) ? stars : 0,
    }];
  });
}
