import { parseSnapshot } from '../../core/snapshot.ts';
import { RepoCityError, type CitySnapshot, type RepoRef } from '../../core/types.ts';

export interface BundledCity extends RepoRef { file: string; description: string; files: number }

const SAFE_FILE = /^[\w-][\w.-]*\.json$/;

async function fetchJson(file: string, signal: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(new URL(`snapshots/${file}`, document.baseURI), { signal });
  } catch {
    throw new RepoCityError(signal.aborted ? 'aborted' : 'network', 'Could not load a bundled city');
  }
  if (!response.ok) throw new RepoCityError('bad-response', `Bundled city returned ${response.status}`);
  return response.json();
}

function isBundledCity(value: unknown): value is BundledCity {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return typeof entry.file === 'string' && SAFE_FILE.test(entry.file)
    && typeof entry.owner === 'string' && typeof entry.name === 'string'
    && typeof entry.description === 'string' && typeof entry.files === 'number';
}

export async function fetchBundledIndex(signal: AbortSignal): Promise<BundledCity[]> {
  const json = await fetchJson('index.json', signal);
  return Array.isArray(json) ? json.filter(isBundledCity) : [];
}

export async function fetchBundledCity(city: BundledCity, signal: AbortSignal): Promise<CitySnapshot> {
  return parseSnapshot(await fetchJson(city.file, signal));
}
