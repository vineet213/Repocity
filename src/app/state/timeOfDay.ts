import { create } from 'zustand';

/** Position on the time dial: 0 is early morning, 1 is night. */
export const MORNING = 0;
const GOLDEN_HOUR = 0.5;
export const NIGHT = 1;
/** From here on the interface is dark. */
const DARK_FROM = 0.64;
const SWEEP_SECONDS = 1.6;

/** Tokens and keys are never stored, only this, the recent searches, cities already fetched and whether the welcome was seen. */
const STORAGE_KEY = 'repocity-time';
const prefersDark = window.matchMedia('(prefers-color-scheme: dark)');
const prefersStill = window.matchMedia('(prefers-reduced-motion: reduce)');

const isTime = (value: number): boolean => Number.isFinite(value) && value >= 0 && value <= 1;

function readChoice(): number | null {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    const time = stored === null ? NaN : Number(stored);
    return isTime(time) ? time : null;
  } catch {
    return null;
  }
}

function storeChoice(time: number): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, time.toFixed(2));
  } catch {
    // Storage can be blocked. The choice then lasts until the page closes.
  }
}

const systemTime = (): number => (prefersDark.matches ? NIGHT : GOLDEN_HOUR);
let hasChosen = readChoice() !== null;
let sweep = 0;

export type Theme = 'day' | 'night';
interface TimeState { time: number; theme: Theme }

const stateFor = (time: number): TimeState => ({ time, theme: time >= DARK_FROM ? 'night' : 'day' });
export const useTime = create<TimeState>()(() => stateFor(readChoice() ?? systemTime()));

/** The attribute goes first, because the scene reads some of its colours from the resulting styles. */
function apply(time: number): void {
  const next = stateFor(time);
  document.documentElement.dataset.theme = next.theme;
  useTime.setState(next);
}

export function scrubTo(time: number): void {
  cancelAnimationFrame(sweep);
  hasChosen = true;
  storeChoice(time);
  apply(time);
}

/** Runs the light through the hours in between, so it is clear what changed. */
export function sweepTo(target: number): void {
  cancelAnimationFrame(sweep);
  hasChosen = true;
  storeChoice(target);
  const from = useTime.getState().time;
  if (prefersStill.matches || from === target) {
    apply(target);
    return;
  }
  const startedAt = performance.now();
  const step = (now: number): void => {
    const t = Math.min(1, Math.max(0, (now - startedAt) / 1000 / SWEEP_SECONDS));
    apply(from + (target - from) * t * t * (3 - 2 * t));
    if (t < 1) sweep = requestAnimationFrame(step);
  };
  sweep = requestAnimationFrame(step);
}

export function nameOfTime(time: number): string {
  if (time < 0.12) return 'Early morning';
  if (time < 0.36) return 'Midday';
  if (time < 0.62) return 'Golden hour';
  if (time < 0.78) return 'Dusk';
  return time < 0.92 ? 'Nightfall' : 'Night';
}

document.documentElement.dataset.theme = useTime.getState().theme;
prefersDark.addEventListener('change', () => { if (!hasChosen) apply(systemTime()); });
