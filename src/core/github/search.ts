import { replaceLoneSurrogates } from '../files.ts';
import { isCount, isObject } from '../json.ts';
import { isRepoRef } from '../parseInput.ts';
import { RepoCityError, type RepoRef } from '../types.ts';
import { createClient, type ClientOptions } from './client.ts';

export interface FoundRepository extends RepoRef { description: string | null; stars: number }

const MAX_RESULTS = 8;
/** GitHub refuses longer queries. */
const MAX_QUERY_LENGTH = 200;

/** Public repositories that match, best first. GitHub counts these requests apart from loading: 10 a minute without a token. */
export async function searchRepositories(query: string, options: ClientOptions = {}): Promise<FoundRepository[]> {
  const words = query.trim().slice(0, MAX_QUERY_LENGTH);
  if (!words) return [];
  const json = await createClient(options).getJson(['search', 'repositories'], { q: `${words} is:public`, per_page: MAX_RESULTS });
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
