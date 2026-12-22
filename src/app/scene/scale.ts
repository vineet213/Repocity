import { Box3, Vector3 } from 'three';
import type { Building } from '../../core/types.ts';
import type { CityModel } from '../state/cityModel.ts';

/** The core lays every city out on 100 by 100 units, whatever the repository's size. All scene sizes assume that. */
export const BOARD = { margin: 6, thickness: 3.4, bevel: 0.3, corner: 7 };
export const WATER_LEVEL = -2.8;
const SLAB_STEP = 0.55;

export const slabTop = (level: number): number => level * SLAB_STEP;

export const baseOf = (city: CityModel, path: string): number => slabTop(city.levels.get(path) ?? 0);

export const roofOf = (city: CityModel, building: Building): Vector3 =>
  new Vector3(building.x, baseOf(city, building.path) + building.height, building.z);

export function boundsOf(city: CityModel): Box3 {
  const { width, depth, buildings } = city.layout;
  const top = buildings.reduce((max, building) => Math.max(max, baseOf(city, building.path) + building.height), 0);
  return new Box3(new Vector3(-width / 2, 0, -depth / 2), new Vector3(width / 2, top, depth / 2));
}
