import { Vector3 } from 'three';
import { showInvisible } from '../../core/pr/invisible.ts';
import { baseName } from '../lib/format.ts';
import type { CityModel } from '../state/cityModel.ts';
import { roofOf, slabTop } from './scale.ts';

export interface Sign {
  id: string;
  kind: 'district' | 'building';
  text: string;
  /** File count, shown small like the block numbers on a street sign. */
  note: string | null;
  anchor: Vector3;
}

const SMALLEST_SHARE = 0.012;
/** A district this large gets signs for its children too, otherwise most of the city would be unnamed. */
const SPLIT_SHARE = 0.35;

/** Largest first, because earlier signs win when two would overlap. */
export function districtSigns(city: CityModel, limit: number): Sign[] {
  const { districts, buildings, width, depth } = city.layout;
  const share = (district: { width: number; depth: number }): number => (district.width * district.depth) / (width * depth);
  const large = new Set(['', ...districts.filter((district) => share(district) >= SPLIT_SHARE).map(({ path }) => path)]);
  const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));
  return districts
    .filter((district) => district.path !== '' && large.has(parentOf(district.path)) && share(district) >= SMALLEST_SHARE)
    .sort((a, b) => share(b) - share(a))
    .slice(0, limit)
    .map((district) => {
      const inside = buildings.filter(({ path }) => path.startsWith(`${district.path}/`));
      const skyline = inside.reduce((max, building) => Math.max(max, building.height), 0);
      return {
        id: `district ${district.path}`,
        kind: 'district',
        text: showInvisible(baseName(district.path)),
        note: String(district.fileCount),
        anchor: new Vector3(district.x, slabTop(district.level) + skyline * 0.6, district.z),
      };
    });
}

export function buildingSign(city: CityModel, path: string, text: string): Sign | null {
  const building = city.buildings.get(path);
  return building ? { id: `building ${path}`, kind: 'building', text: showInvisible(text), note: null, anchor: roofOf(city, building) } : null;
}
