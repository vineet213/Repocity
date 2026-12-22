import type { CitySnapshot, RepoRef } from '../../core/types.ts';

const MAX_CITIES = 5;
const cities = new Map<string, CitySnapshot>();
const keyOf = (ref: RepoRef): string => `${ref.owner}/${ref.name}`.toLowerCase();

/** Cities fetched in this tab. An anonymous visitor can only afford about three an hour, so revisits must be free. */
export function recallCity(ref: RepoRef): CitySnapshot | undefined {
  const key = keyOf(ref);
  const snapshot = cities.get(key);
  if (snapshot) {
    // Moves it to the end, so the one unused for longest is dropped first.
    cities.delete(key);
    cities.set(key, snapshot);
  }
  return snapshot;
}

export function rememberCity(ref: RepoRef, snapshot: CitySnapshot): void {
  cities.delete(keyOf(ref));
  cities.set(keyOf(ref), snapshot);
  for (const oldest of cities.keys()) {
    if (cities.size <= MAX_CITIES) return;
    cities.delete(oldest);
  }
}
