import { parseSnapshot } from '../../core/snapshot.ts';
import type { CitySnapshot, RepoRef } from '../../core/types.ts';

const MAX_CITIES = 5;
const cities = new Map<string, CitySnapshot>();
const keyOf = (ref: RepoRef): string => `${ref.owner}/${ref.name}`.toLowerCase();

/** Cities fetched in this tab. Requests to GitHub are scarce, so revisits must be free. */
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

const STORE = 'repocity-cities';
const MAX_STORED = 8;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const addressOf = (ref: RepoRef): string => new URL(`cached/${keyOf(ref)}`, document.baseURI).href;

/** A city this browser fetched within a day. It holds public data only, and is checked like any other download. */
export async function readStoredCity(ref: RepoRef): Promise<CitySnapshot | null> {
  try {
    const store = await caches.open(STORE);
    const response = await store.match(addressOf(ref));
    if (!response) return null;
    const snapshot = parseSnapshot(await response.json());
    if (Date.now() - Date.parse(snapshot.meta.fetchedAt) < MAX_AGE_MS) return snapshot;
    await store.delete(addressOf(ref));
  } catch {
    // Storage can be blocked, full or damaged. GitHub still has the original.
  }
  return null;
}

export async function storeCity(ref: RepoRef, snapshot: CitySnapshot): Promise<void> {
  try {
    const store = await caches.open(STORE);
    await store.delete(addressOf(ref));
    await store.put(addressOf(ref), Response.json(snapshot));
    // Keys come back oldest first.
    const stored = await store.keys();
    await Promise.all(stored.slice(0, Math.max(0, stored.length - MAX_STORED)).map((request) => store.delete(request)));
  } catch {
    // Only a convenience.
  }
}
