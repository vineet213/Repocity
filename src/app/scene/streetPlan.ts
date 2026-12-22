import type { CityModel } from '../state/cityModel.ts';
import { chance } from './buildingForm.ts';
import { BOARD } from './scale.ts';

export interface Spot { x: number; z: number; size: number }
export interface Tree extends Spot {
  /** On a slab rather than on the quay. */
  isRaised: boolean;
  /** 0 to 1, for a little variety in green. */
  shade: number;
}

const TREE_SPACING = 2.7;
const QUAY_TREE_SPACING = 3.4;
const QUAY_TREE_INSET = 2.9;
const LAMP_SPACING = 7;
const MAX_TREES = 420;
const MAX_LAMPS = 160;
/** Smaller top-level folders have no room for a tree-lined edge. */
const MIN_SIDE = 9;

/** Walks the edges of the top-level districts, which are what the main streets run between. */
function walkMainStreets(city: CityModel, spacing: number, offset: number, visit: (x: number, z: number, id: string) => void): void {
  for (const { path, level, x, z, width, depth } of city.layout.districts) {
    if (level !== 1 || Math.min(width, depth) < MIN_SIDE) continue;
    const halfWidth = width / 2 + offset;
    const halfDepth = depth / 2 + offset;
    for (let at = spacing / 2; at < width; at += spacing) {
      visit(x - width / 2 + at, z - halfDepth, `${path} n ${at}`);
      visit(x - width / 2 + at, z + halfDepth, `${path} s ${at}`);
    }
    for (let at = spacing / 2; at < depth; at += spacing) {
      visit(x - halfWidth, z - depth / 2 + at, `${path} w ${at}`);
      visit(x + halfWidth, z - depth / 2 + at, `${path} e ${at}`);
    }
  }
}

/** Decoration only: an avenue along the quay, and trees on the pavement of main streets. Never on a plot. */
export function planTrees(city: CityModel): Tree[] {
  const trees: Tree[] = [];
  const plant = (x: number, z: number, id: string, isRaised: boolean): void => {
    trees.push({ x, z, size: (isRaised ? 0.85 : 1.35) + chance(id, 21) * 0.6, isRaised, shade: chance(id, 22) });
  };
  const halfWidth = city.layout.width / 2 + BOARD.margin - QUAY_TREE_INSET;
  const halfDepth = city.layout.depth / 2 + BOARD.margin - QUAY_TREE_INSET;
  for (let at = -halfWidth + BOARD.corner; at <= halfWidth - BOARD.corner; at += QUAY_TREE_SPACING) {
    for (const side of [-1, 1]) if (chance(`${at} ${side}`, 23) < 0.86) plant(at, side * halfDepth, `quay z ${side} ${at}`, false);
  }
  for (let at = -halfDepth + BOARD.corner; at <= halfDepth - BOARD.corner; at += QUAY_TREE_SPACING) {
    for (const side of [-1, 1]) if (chance(`${side} ${at}`, 24) < 0.86) plant(side * halfWidth, at, `quay x ${side} ${at}`, false);
  }
  walkMainStreets(city, TREE_SPACING, -0.42, (x, z, id) => {
    if (chance(id, 20) < 0.68 && trees.length < MAX_TREES) plant(x, z, id, true);
  });
  return trees;
}

export function planLamps(city: CityModel): Spot[] {
  const lamps: Spot[] = [];
  walkMainStreets(city, LAMP_SPACING, 0.5, (x, z) => { if (lamps.length < MAX_LAMPS) lamps.push({ x, z, size: 5 }); });
  return lamps;
}
