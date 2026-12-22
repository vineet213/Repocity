import { create } from 'zustand';
import type { ParsedInput } from '../../core/parseInput.ts';
import { buildTour } from '../../core/tour.ts';
import type { LoadProgress, TourStop } from '../../core/types.ts';
import type { BundledCity } from '../lib/snapshots.ts';
import type { CityModel, PullModel } from './cityModel.ts';

export type PanelId = 'search' | 'file' | 'tour' | 'pull' | 'settings' | 'key' | 'replay' | 'picture';

export interface LoadRequest {
  target: ParsedInput;
  /** The first of these that exists is selected once the city stands. */
  files: readonly string[];
  /** `ready` takes a city from this session or a bundled one when there is one; `github` always fetches. */
  source: 'ready' | 'github';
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

interface AppState {
  bundled: BundledCity[];
  load: LoadState;
  city: CityModel | null;
  pull: PullModel | null;
  selected: string | null;
  hovered: string | null;
  /** False until the visitor has opened something or closed the introduction. */
  isIntroduced: boolean;
  panel: PanelId | null;
  tour: { stops: TourStop[]; index: number } | null;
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
  isIntroduced: false,
  panel: null,
  tour: null,
  insets: { right: 0, bottom: 0 },
  view: { sequence: 0, move: 'home' },
  githubToken: '',
  anthropicKey: '',

  showCity: (city, pull) =>
    set({ city, pull, load: { status: 'idle' }, selected: null, hovered: null, tour: null, panel: pull ? 'pull' : null }),

  select: (path) => {
    const { city, pull, load } = get();
    if (path !== null && !city?.buildings.has(path)) return;
    if (path !== null && load.status === 'missing-file') set({ load: { status: 'idle' } });
    if (path === null) set({ selected: null, tour: null, panel: pull ? 'pull' : null });
    else set({ selected: path, tour: null, panel: 'file', isIntroduced: true });
  },

  openPanel: (panel) => set({ panel, tour: null, isIntroduced: true, ...(panel === 'pull' || panel === 'replay' ? { selected: null } : {}) }),

  closePanel: () => {
    const { panel, pull, selected } = get();
    if (panel === 'file') set({ selected: null, panel: pull ? 'pull' : null });
    else if (selected) set({ panel: 'file', tour: null });
    else set({ panel: null, tour: null });
  },

  startTour: () => {
    const { city } = get();
    if (!city) return;
    const stops = buildTour(city.snapshot, city.graph);
    if (stops.length > 0) set({ tour: { stops, index: 0 }, selected: null, panel: 'tour', isIntroduced: true });
  },

  goToStop: (index) => {
    const { tour } = get();
    if (tour && index >= 0 && index < tour.stops.length) set({ tour: { ...tour, index } });
  },

  moveView: (move) => set({ view: { sequence: get().view.sequence + 1, move } }),
}));
