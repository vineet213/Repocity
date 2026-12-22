import type { CityModel } from '../state/cityModel.ts';
import type { Timeline } from '../state/replay.ts';

const SHORT_RISE = { building: 0.7, spread: 0.6 };
/** The first arrival takes its time, together with the camera. */
const OPENING_RISE = { building: 1.1, spread: 2.9 };

const easeOut = (t: number): number => 1 - (1 - t) ** 3;
const clampToUnit = (value: number): number => Math.min(1, Math.max(0, value));

/** Share of its height each building has reached, in layout order. */
export type Growth = readonly number[];

export const fullyGrown = (count: number): Growth => new Array<number>(count).fill(1);

export const riseSeconds = (isOpening: boolean): number => {
  const { building, spread } = isOpening ? OPENING_RISE : SHORT_RISE;
  return building + spread;
};

/** The entrance: a wave from the centre outwards. */
export function riseAt(city: CityModel, seconds: number, isOpening: boolean): Growth {
  const { building, spread } = isOpening ? OPENING_RISE : SHORT_RISE;
  const reach = Math.hypot(city.layout.width, city.layout.depth) / 2;
  return city.layout.buildings.map(({ x, z }) => easeOut(clampToUnit((seconds - (Math.hypot(x, z) / reach) * spread) / building)));
}

/** The replay: buildings rise in order of arrival, a few at a time. */
export function replayAt(city: CityModel, { ranks }: Timeline, position: number): Growth {
  const total = city.layout.buildings.length;
  const wave = Math.max(3, total * 0.03);
  const front = position * (total + wave);
  return city.layout.buildings.map(({ path }) => easeOut(clampToUnit((front - (ranks.get(path) ?? total)) / wave)));
}
