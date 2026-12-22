import { create } from 'zustand';
import type { ParsedInput } from '../../core/parseInput.ts';
import { buildTour } from '../../core/tour.ts';
import type { LoadProgress, TourStop } from '../../core/types.ts';
import { rememberWelcome, wasWelcomed } from '../lib/firstVisit.ts';
import type { BundledCity } from '../lib/snapshots.ts';
import type { CityModel, PullModel } from './cityModel.ts';

export type PanelId = 'search' | 'file' | 'tour' | 'pull' | 'settings' | 'key' | 'replay' | 'picture';

export interface LoadRequest {
  target: ParsedInput;
  /** The first of these that exists is selected once the city stands. */
  files: readonly string[];
  /** `ready` takes a city from this session or a bundled one when there is one; `github` always fetches. */
  source: 'ready' | 'github';
  /** Asked for in the search box, so it belongs in the recent list once it opens. */
  isSearched?: boolean;
}

type LoadState =
  | { status: 'idle' }
  | { status: 'loading'; request: LoadRequest; progress: LoadProgress | null }
  | { status: 'failed'; request: LoadRequest | null; error: unknown; hadToken: boolean }
  | { status: 'missing-file'; path: string };

export type ViewMove = 'home' | 'closer' | 'further' | 'left' | 'right' | 'forward' | 'back' | 'turn-left' | 'turn-right';
interface ViewCommand { sequence: number; move: ViewMove }

/** Screen edges covered by interface, in CSS pixels, so the camera can frame what is left. */
export interface Insets { right: number; bottom: number }

/** Where a file was opened from, so there is a way back. */
type Place = Pick<AppState, 'panel' | 'tour' | 'selected'>;
/** Going through more files than this forgets the first ones. */
const MAX_TRAIL = 30;

interface AppState {
  bundled: BundledCity[];
  load: LoadState;
  city: CityModel | null;
  pull: PullModel | null;
  selected: string | null;
  hovered: string | null;
  /** False until the visitor, now or on an earlier visit, has opened something or closed the introduction. */
  isIntroduced: boolean;
  panel: PanelId | null;
  tour: { stops: TourStop[]; index: number } | null;
  /** Most recent last. Only used while a file is open. */
  trail: readonly Place[];
  query: string;
  /** Words for the search box to look up, handed over from elsewhere. */
  searchFor: string | null;
  insets: Insets;
  view: ViewCommand;
  /** Held here only. Never persisted, logged or put in a URL. */
  githubToken: string;
  /** Held here only. Never persisted, logged or put in a URL. */
  anthropicKey: string;

  showCity: (city: CityModel, pull: PullModel | null) => void;
  select: (path: string | null) => void;
  openPanel: (panel: PanelId) => void;
  closePanel: () => void;
  goBack: () => void;
  startTour: () => void;
  goToStop: (index: number) => void;
  moveView: (move: ViewMove) => void;
}

export const useApp = create<AppState>()((set, get) => ({
  bundled: [],
  load: { status: 'idle' },
  city: null,
  pull: null,
  selected: null,
  hovered: null,
  isIntroduced: wasWelcomed(),
  panel: null,
  tour: null,
  trail: [],
  query: '',
  searchFor: null,
  insets: { right: 0, bottom: 0 },
  view: { sequence: 0, move: 'home' },
  githubToken: '',
  anthropicKey: '',

  showCity: (city, pull) =>
    set({ city, pull, load: { status: 'idle' }, selected: null, hovered: null, tour: null, trail: [], query: '', panel: pull ? 'pull' : null }),

  select: (path) => {
    const { city, pull, load, panel, tour, selected, trail } = get();
    if (path !== null && !city?.buildings.has(path)) return;
    if (path !== null && load.status === 'missing-file') set({ load: { status: 'idle' } });
    if (path === null) {
      set({ selected: null, tour: null, trail: [], panel: pull ? 'pull' : null });
      return;
    }
    const isStep = panel === 'tour' || panel === 'search' || panel === 'pull' || (panel === 'file' && selected !== path);
    set({ selected: path, tour: null, panel: 'file', isIntroduced: true, ...(isStep ? { trail: [...trail, { panel, tour, selected }].slice(-MAX_TRAIL) } : {}) });
  },

  openPanel: (panel) => {
    set({ panel, tour: null, isIntroduced: true, ...(panel === 'pull' || panel === 'replay' ? { selected: null, trail: [] } : {}) });
    if (panel === 'replay') get().moveView('home');
  },

  closePanel: () => {
    const { panel, pull, selected, tour } = get();
    if (panel === 'file') set({ selected: null, trail: [], panel: pull ? 'pull' : null });
    else if (selected) set({ panel: 'file', tour: null });
    else set({ panel: null, tour: null });
    // The tour moved the camera, so it also brings it back.
    if (tour) get().moveView('home');
  },

  goBack: () => {
    const { trail } = get();
    const place = trail.at(-1);
    if (place) set({ ...place, trail: trail.slice(0, -1) });
  },

  startTour: () => {
    const { city } = get();
    if (!city) return;
    const stops = buildTour(city.snapshot, city.graph);
    if (stops.length > 0) set({ tour: { stops, index: 0 }, selected: null, trail: [], panel: 'tour', isIntroduced: true });
  },

  goToStop: (index) => {
    const { tour } = get();
    if (tour && index >= 0 && index < tour.stops.length) set({ tour: { ...tour, index } });
  },

  moveView: (move) => set({ view: { sequence: get().view.sequence + 1, move } }),
}));

useApp.subscribe(({ isIntroduced }, previous) => { if (isIntroduced && !previous.isIntroduced) rememberWelcome(); });
