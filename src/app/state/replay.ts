import { create } from 'zustand';
import type { CityModel } from './cityModel.ts';

const REPLAY_SECONDS = 20;
/** Below this share of dated files the order would be a guess. */
const DATED_SHARE = 0.9;

export interface Timeline {
  /** Position in the order of arrival, per path. */
  ranks: ReadonlyMap<string, number>;
  /** Day each file arrived, in that order. Null for files without a date, which come last. */
  days: readonly (string | null)[];
  undated: number;
}

/** Null when the city's history is not known well enough. */
export function timelineOf(city: CityModel): Timeline | null {
  const files = [...city.snapshot.files].sort((a, b) =>
    (a.addedOn ?? '9999').localeCompare(b.addedOn ?? '9999') || (a.path < b.path ? -1 : 1));
  const undated = files.filter((file) => file.addedOn === undefined).length;
  if (files.length < 2 || undated / files.length > 1 - DATED_SHARE) return null;
  return { ranks: new Map(files.map(({ path }, index) => [path, index])), days: files.map((file) => file.addedOn ?? null), undated };
}

interface ReplayState {
  timeline: Timeline | null;
  /** 0 is an empty island, 1 is today. */
  position: number;
  isPlaying: boolean;
}

export const useReplay = create<ReplayState>()(() => ({ timeline: null, position: 1, isPlaying: false }));

let frame = 0;

function play(): void {
  cancelAnimationFrame(frame);
  const { position } = useReplay.getState();
  const start = position >= 1 ? 0 : position;
  useReplay.setState({ isPlaying: true, position: start });
  let startedAt: number | null = null;
  const step = (now: number): void => {
    startedAt ??= now;
    const next = Math.min(1, start + (now - startedAt) / 1000 / REPLAY_SECONDS);
    useReplay.setState({ position: next, isPlaying: next < 1 });
    if (next < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}

function pause(): void {
  cancelAnimationFrame(frame);
  useReplay.setState({ isPlaying: false });
}

export function toggleReplay(): void {
  if (useReplay.getState().isPlaying) pause();
  else play();
}

export function scrubReplay(position: number): void {
  pause();
  useReplay.setState({ position });
}

export function openReplay(timeline: Timeline, startsPlaying: boolean): void {
  useReplay.setState({ timeline, position: 0, isPlaying: false });
  if (startsPlaying) play();
}

export function closeReplay(): void {
  pause();
  useReplay.setState({ timeline: null, position: 1 });
}
