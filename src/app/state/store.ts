import { create } from 'zustand';
import type { ParsedInput } from '../../core/parseInput.ts';
import { buildTour } from '../../core/tour.ts';
import type { LoadProgress, TourStop } from '../../core/types.ts';
import type { BundledCity } from '../lib/snapshots.ts';
import type { CityModel, PullModel } from './cityModel.ts';

export type PanelId = 'search' | 'file' | 'tour' | 'pull' | 'settings' | 'key' | 'replay';

type LoadState =
  | { status: 'idle' }
  | { status: 'loading'; target: ParsedInput; progress: LoadProgress | null }
  | { status: 'failed'; target: ParsedInput | null; error: unknown };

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
  panel: null,
  tour: null,
  insets: { right: 0, bottom: 0 },
  view: { sequence: 0, move: 'home' },
  githubToken: '',
  anthropicKey: '',

  showCity: (city, pull) =>
    set({ city, pull, load: { status: 'idle' }, selected: null, hovered: null, tour: null, panel: pull ? 'pull' : null }),

  select: (path) => {
    const { city, pull } = get();
    if (path !== null && !city?.buildings.has(path)) return;
    if (path === null) set({ selected: null, tour: null, panel: pull ? 'pull' : null });
    else set({ selected: path, tour: null, panel: 'file' });
  },

  openPanel: (panel) => set({ panel, tour: null, ...(panel === 'pull' || panel === 'replay' ? { selected: null } : {}) }),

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
    if (stops.length > 0) set({ tour: { stops, index: 0 }, selected: null, panel: 'tour' });
  },

  goToStop: (index) => {
    const { tour } = get();
    if (tour && index >= 0 && index < tour.stops.length) set({ tour: { ...tour, index } });
  },

  moveView: (move) => set({ view: { sequence: get().view.sequence + 1, move } }),
}));
