import { Color, MathUtils } from 'three';
import type { Building } from '../../core/types.ts';
import type { CityModel, PullMark, PullModel } from '../state/cityModel.ts';
import type { Theme } from '../state/timeOfDay.ts';
import { chance, formOf } from './buildingForm.ts';

/** Every scene colour, read from styles/tokens.css so the city, its key and the interface cannot drift apart. */
const TOKENS = {
  limestone: '--limestone', brick: '--brick', brickPale: '--brick-pale', render: '--render', concrete: '--concrete',
  copper: '--copper', slate: '--slate', heatMid: '--heat-mid', heatHigh: '--heat-high', receded: '--receded', selected: '--selected', ink: '--ink',
  added: '--pr-added', modified: '--pr-modified', removed: '--pr-removed', impactedNear: '--pr-impacted-near', impactedFar: '--pr-impacted-far',
  street: '--street', slab1: '--slab-1', slab2: '--slab-2', slab3: '--slab-3', slab4: '--slab-4', tree: '--tree', treeLight: '--tree-light',
  glass: '--glass', lamp: '--lamp', shade: '--shade', arcOut: '--arc-out', arcIn: '--arc-in',
} as const;

export type Scenery = Record<keyof typeof TOKENS, Color> & { isNight: boolean };

/** The document must already carry the theme, because the values come from its computed style. */
export function readScenery(theme: Theme): Scenery {
  const style = getComputedStyle(document.documentElement);
  const colors = Object.fromEntries(
    Object.entries(TOKENS).map(([name, property]) => [name, new Color(style.getPropertyValue(property).trim())]),
  ) as Record<keyof typeof TOKENS, Color>;
  return { ...colors, isNight: theme === 'night' };
}

export const slabColor = (scenery: Scenery, level: number): Color =>
  [scenery.slab1, scenery.slab2, scenery.slab3][level - 1] ?? scenery.slab4;

export interface Look {
  wall: Color;
  roof: Color;
  glow: number;
  /** Share of windows lit. Only visible at night. */
  lit: number;
}

export interface Emphasis {
  selected: string | null;
  hovered: string | null;
  /** Shown in the selection colour by the tour. */
  spotlit: ReadonlySet<string>;
  /** When set, every other building recedes. */
  focus: ReadonlySet<string> | null;
}

/** 0 for untouched files, 1 for the most changed one. Logarithmic, because change counts are heavily skewed. */
const heatOf = (changes: number, maxChanges: number): number => Math.log1p(changes) / Math.log1p(maxChanges);

const mix = (from: Color, to: Color, amount: number): Color => from.clone().lerp(to, amount);

/** What a building is made of says what kind of file it is, before heat or status colours it. */
function materialsOf(building: Building, scenery: Scenery): { wall: Color; roof: Color } {
  const { path } = building;
  switch (formOf(building)) {
    case 'tower': return { wall: scenery.limestone, roof: scenery.limestone };
    case 'block': return { wall: mix(scenery.brick, scenery.brickPale, chance(path, 30)), roof: scenery.concrete };
    case 'hall': return { wall: mix(scenery.render, scenery.limestone, chance(path, 31) * 0.6), roof: scenery.copper };
    case 'shed': return { wall: scenery.render, roof: scenery.slate };
    case 'plain': return { wall: scenery.concrete, roof: scenery.concrete };
  }
}

function heatLook(heat: number, wall: Color, roof: Color, scenery: Scenery): Look {
  const { heatMid, heatHigh } = scenery;
  const hot = heat < 0.5 ? heatMid : mix(heatMid, heatHigh, heat * 2 - 1);
  // Rarely changed files keep their own material. Blending slowly would only turn copper and brick a muddy brown.
  const share = MathUtils.smoothstep(heat, 0.24, 0.46);
  return { wall: mix(wall, hot, share), roof: mix(roof, hot, share), glow: heat ** 3 * 0.24, lit: 0.1 + heat ** 1.5 * 0.8 };
}

function pullLook(mark: PullMark | undefined, wall: Color, roof: Color, scenery: Scenery): Look {
  const painted = (color: Color, glow: number, lit: number): Look => ({ wall: color, roof: color, glow, lit });
  switch (mark?.kind) {
    case undefined: return { wall: mix(wall, scenery.receded, 0.45), roof: mix(roof, scenery.receded, 0.45), glow: 0, lit: 0.1 };
    case 'added': return painted(scenery.added, 0.2, 0.5);
    case 'modified': return painted(scenery.modified, 0.2, 0.5);
    case 'removed': return painted(scenery.removed, 0.2, 0);
    case 'impacted': return painted(mix(scenery.impactedNear, scenery.impactedFar, Math.min(1, (mark.distance - 1) / 3)), 0.04, 0.15);
  }
}

export function lookOf(building: Building, city: CityModel, pull: PullModel | null, emphasis: Emphasis, scenery: Scenery): Look {
  const { path } = building;
  if (path === emphasis.selected || emphasis.spotlit.has(path)) {
    return { wall: scenery.selected, roof: scenery.selected, glow: 0.06, lit: 0.6 };
  }
  const { wall, roof } = materialsOf(building, scenery);
  let look = pull
    ? pullLook(pull.marks.get(path), wall, roof, scenery)
    : heatLook(heatOf(city.files.get(path)?.changes ?? 0, city.maxChanges), wall, roof, scenery);
  if (emphasis.focus && !emphasis.focus.has(path)) {
    look = { wall: mix(look.wall, scenery.receded, 0.72), roof: mix(look.roof, scenery.receded, 0.72), glow: 0, lit: look.lit * 0.4 };
  }
  if (path === emphasis.hovered) look = { ...look, wall: mix(look.wall, scenery.ink, 0.35), roof: mix(look.roof, scenery.ink, 0.35) };
  return look;
}
