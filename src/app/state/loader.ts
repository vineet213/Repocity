import { loadPullRequest, loadRepository, type LoadOptions } from '../../core/github/load.ts';
import type { ParsedInput } from '../../core/parseInput.ts';
import { RepoCityError, type CitySnapshot } from '../../core/types.ts';
import { addRecent } from '../lib/recent.ts';
import { formatRoute, parseAddress, parseRoute, sameRepo, type Route } from '../lib/route.ts';
import { BundledCityError, fetchBundledCity, fetchBundledIndex, type BundledCity } from '../lib/snapshots.ts';
import { readStoredCity, recallCity, rememberCity, storeCity } from './cityCache.ts';
import { buildCity, buildPullCity } from './cityModel.ts';
import { useApp, type LoadRequest } from './store.ts';

const HOME: ParsedInput = { kind: 'repo', ref: { owner: 'expressjs', name: 'express' } };

/** Long enough for the loading screen to cover the old city before the new one takes its place. */
const COVER_MS = 420;
const prefersStill = window.matchMedia('(prefers-reduced-motion: reduce)');

let current: AbortController | null = null;
let bundledIndex: Promise<BundledCity[] | null> | null = null;

/** Null when the list cannot be read. Not tied to one load, so it survives a load being replaced. A failure is retried on the next load. */
function loadBundledIndex(): Promise<BundledCity[] | null> {
  bundledIndex ??= fetchBundledIndex(new AbortController().signal).then(
    (cities) => {
      useApp.setState({ bundled: cities });
      return cities;
    },
    () => {
      bundledIndex = null;
      return null;
    },
  );
  return bundledIndex;
}

/** Replaces whatever is loading. Results of a replaced load are dropped. */
export async function load(request: LoadRequest): Promise<void> {
  current?.abort();
  const controller = new AbortController();
  current = controller;
  const { signal } = controller;
  const { target, files } = request;
  const startedAt = performance.now();
  const hadToken = useApp.getState().githubToken !== '';
  useApp.setState({ load: { status: 'loading', request, progress: null } });
  useApp.setState({ panel: null, tour: null, trail: [] });

  try {
    const options = loadOptions(request, signal);
    // The pull request goes first: if it does not exist, there is no point spending requests on the repository.
    const pr = target.kind === 'pull' ? await loadPullRequest(target.ref, target.number, options) : null;
    const snapshot = await loadCity(request, options, signal);
    signal.throwIfAborted();

    const { city, pull } = pr ? buildPullCity(snapshot, pr) : { city: buildCity(snapshot), pull: null };
    if (useApp.getState().city && !prefersStill.matches) {
      await new Promise((resolve) => setTimeout(resolve, startedAt + COVER_MS - performance.now()));
      signal.throwIfAborted();
    }
    useApp.getState().showCity(city, pull);
    if (request.isSearched) addRecent(snapshot.meta);
    showFile(files);
  } catch (error) {
    if (signal.aborted) return;
    useApp.setState({ load: { status: 'failed', request, error, hadToken } });
  }
}

function showFile(files: readonly string[]): void {
  const { city, select } = useApp.getState();
  const [wanted] = files;
  const found = files.find((path) => city?.buildings.has(path));
  if (wanted !== undefined && found === undefined) useApp.setState({ load: { status: 'missing-file', path: wanted } });
  else select(found ?? null);
}

async function loadCity({ target: { ref }, source }: LoadRequest, options: LoadOptions, signal: AbortSignal): Promise<CitySnapshot> {
  if (source === 'ready') {
    const recalled = recallCity(ref);
    if (recalled) return recalled;
    const cities = await loadBundledIndex();
    // The start page must never cost GitHub requests, not even when this site is broken.
    if (!cities && sameRepo(ref, HOME.ref)) throw navigator.onLine ? new BundledCityError() : new RepoCityError('network', 'Offline');
    const bundled = cities?.find((city) => sameRepo(city, ref));
    if (bundled) return fetchBundledCity(bundled, signal);
    const stored = await readStoredCity(ref);
    if (stored) {
      rememberCity(ref, stored);
      return stored;
    }
  }
  const snapshot = await loadRepository(ref, options);
  rememberCity(ref, snapshot);
  void storeCity(ref, snapshot);
  return snapshot;
}

function loadOptions(request: LoadRequest, signal: AbortSignal): LoadOptions {
  const { githubToken } = useApp.getState();
  return {
    signal,
    ...(githubToken ? { token: githubToken } : {}),
    onProgress: (progress) => {
      if (!signal.aborted) useApp.setState({ load: { status: 'loading', request, progress } });
    },
  };
}

/** Goes back to the city on screen, including its address. */
export function cancelLoad(): void {
  current?.abort();
  useApp.setState({ load: { status: 'idle' } });
  const { city, pull, selected, panel, select } = useApp.getState();
  if (!city) return;
  if (selected && !panel) select(selected);
  const { meta } = city.snapshot;
  const target: ParsedInput = pull ? { kind: 'pull', ref: meta, number: pull.pr.number } : { kind: 'repo', ref: meta };
  window.history.replaceState(null, '', formatRoute(target, selected));
}

/** Opens whatever someone typed. Returns false when it is not a GitHub address. */
export function openAddress(text: string): boolean {
  const route = parseAddress(text);
  if (!route) return false;
  const hash = formatRoute(route.target, route.files[0]);
  // Unlike setting location.hash, this does not start a second load.
  if (window.location.hash !== hash) window.history.pushState(null, '', hash);
  openRoute(route, true);
  return true;
}

function openRoute(route: Route, isSearched = false): void {
  const { city, pull } = useApp.getState();
  if (city && !pull && route.target.kind === 'repo' && sameRepo(city.snapshot.meta, route.target.ref)) {
    // Another file in the city that is already standing.
    current?.abort();
    useApp.setState({ load: { status: 'idle' } });
    showFile(route.files);
    if (isSearched) addRecent(city.snapshot.meta);
  } else {
    void load({ ...route, source: 'ready', isSearched });
  }
}

function openFromAddressBar(): void {
  const { hash } = window.location;
  const isStart = hash === '' || hash === '#' || hash === '#/';
  const route = isStart ? { target: HOME, files: [] } : parseRoute(hash);
  if (route) {
    openRoute(route);
    return;
  }
  current?.abort();
  useApp.setState({ load: { status: 'failed', request: null, error: new RepoCityError('invalid-input', 'Unreadable address'), hadToken: false } });
}

/** A new token is saved to get past a limit or a refusal, so that load is tried again. */
function retryWithNewToken(): () => void {
  return useApp.subscribe(({ githubToken, load: state }, previous) => {
    if (githubToken === '' || githubToken === previous.githubToken || state.status !== 'failed' || !state.request) return;
    const { error } = state;
    if (error instanceof RepoCityError && (error.code === 'rate-limited' || error.code === 'unauthorized')) void load(state.request);
  });
}

/** Keeps the address in step with the selected file. It replaces the entry, so Back leaves the city instead of undoing every click. */
function followSelection(): () => void {
  return useApp.subscribe(({ city, pull, selected }, previous) => {
    if (selected === previous.selected || city !== previous.city || !city || pull) return;
    window.history.replaceState(null, '', formatRoute({ kind: 'repo', ref: city.snapshot.meta }, selected));
  });
}

export function startRouting(): () => void {
  void loadBundledIndex();
  openFromAddressBar();
  const stopFollowing = followSelection();
  const stopRetrying = retryWithNewToken();
  window.addEventListener('hashchange', openFromAddressBar);
  return () => {
    stopFollowing();
    stopRetrying();
    window.removeEventListener('hashchange', openFromAddressBar);
    current?.abort();
  };
}
