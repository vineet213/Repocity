import { loadPullRequest, loadRepository, type LoadOptions } from '../../core/github/load.ts';
import { parseGitHubInput, type ParsedInput } from '../../core/parseInput.ts';
import { RepoCityError, type CitySnapshot, type RepoRef } from '../../core/types.ts';
import { formatRoute, parseRoute, sameRepo } from '../lib/route.ts';
import { fetchBundledCity, fetchBundledIndex, type BundledCity } from '../lib/snapshots.ts';
import { recallCity, rememberCity } from './cityCache.ts';
import { buildCity, buildPullCity } from './cityModel.ts';
import { useApp } from './store.ts';

const HOME: ParsedInput = { kind: 'repo', ref: { owner: 'expressjs', name: 'express' } };

let current: AbortController | null = null;
let bundledIndex: Promise<BundledCity[]> | null = null;

/** Not tied to one load, so it survives a load being replaced. A failure is retried on the next load. */
function loadBundledIndex(): Promise<BundledCity[]> {
  bundledIndex ??= fetchBundledIndex(new AbortController().signal).then(
    (cities) => {
      useApp.setState({ bundled: cities });
      return cities;
    },
    () => {
      bundledIndex = null;
      return [];
    },
  );
  return bundledIndex;
}

/** `ready` takes a city from this session or a bundled one when there is one; `github` always fetches. */
type CitySource = 'ready' | 'github';

/** Replaces whatever is loading. Results of a replaced load are dropped. */
export async function openTarget(target: ParsedInput, source: CitySource = 'ready'): Promise<void> {
  current?.abort();
  const controller = new AbortController();
  current = controller;
  const { signal } = controller;
  useApp.setState({ load: { status: 'loading', target, progress: null } });

  try {
    const options = loadOptions(target, signal);
    // The pull request goes first: if it does not exist, there is no point spending requests on the repository.
    const pr = target.kind === 'pull' ? await loadPullRequest(target.ref, target.number, options) : null;
    const snapshot = await loadCity(target.ref, source, options, signal);
    signal.throwIfAborted();

    const { city, pull } = pr ? buildPullCity(snapshot, pr) : { city: buildCity(snapshot), pull: null };
    useApp.getState().showCity(city, pull);
  } catch (error) {
    if (signal.aborted) return;
    useApp.setState({ load: { status: 'failed', target, error } });
  }
}

async function loadCity(ref: RepoRef, source: CitySource, options: LoadOptions, signal: AbortSignal): Promise<CitySnapshot> {
  if (source === 'ready') {
    const recalled = recallCity(ref);
    if (recalled) return recalled;
    const bundled = (await loadBundledIndex()).find((city) => sameRepo(city, ref));
    if (bundled) return fetchBundledCity(bundled, signal);
  }
  const snapshot = await loadRepository(ref, options);
  rememberCity(ref, snapshot);
  return snapshot;
}

function loadOptions(target: ParsedInput, signal: AbortSignal): LoadOptions {
  const { githubToken } = useApp.getState();
  return {
    signal,
    ...(githubToken ? { token: githubToken } : {}),
    onProgress: (progress) => {
      if (!signal.aborted) useApp.setState({ load: { status: 'loading', target, progress } });
    },
  };
}

export function cancelLoad(): void {
  current?.abort();
  useApp.setState({ load: { status: 'idle' } });
}

/** Goes through the address bar, so back, forward and sharing all work. */
export function navigate(target: ParsedInput): void {
  const route = formatRoute(target);
  if (window.location.hash === route) void openTarget(target);
  else window.location.hash = route;
}

/** Returns false when the text is not a GitHub address. */
export function navigateToText(text: string): boolean {
  const target = parseGitHubInput(text);
  if (!target) return false;
  navigate(target);
  return true;
}

function openFromAddressBar(): void {
  const { hash } = window.location;
  const target = parseRoute(hash);
  if (target) {
    void openTarget(target);
  } else if (hash === '' || hash === '#' || hash === '#/') {
    void openTarget(HOME);
  } else {
    current?.abort();
    useApp.setState({ load: { status: 'failed', target: null, error: new RepoCityError('invalid-input', 'Unreadable address') } });
  }
}

export function startRouting(): () => void {
  void loadBundledIndex();
  openFromAddressBar();
  window.addEventListener('hashchange', openFromAddressBar);
  return () => {
    window.removeEventListener('hashchange', openFromAddressBar);
    current?.abort();
  };
}
