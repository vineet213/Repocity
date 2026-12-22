import { isCode, isIncidental, isTest, languageOf } from '../../core/files.ts';
import type { Building } from '../../core/types.ts';
import type { Facade } from './facadeMaterial.ts';

/** What a file is decides what it looks like. ui/MapKey.tsx explains these to people. */
export type Form = 'tower' | 'block' | 'hall' | 'shed' | 'plain';
const FACADES: Record<Form, Facade> = { tower: 'tall', block: 'punched', hall: 'arched', shed: 'punched', plain: 'blank' };

export type PartShape = 'box' | 'gable' | 'vault';

/** One piece of a building. x and z are offsets from the building's centre, y is the height of its base above the slab. */
export interface Part {
  owner: number;
  shape: PartShape;
  x: number; y: number; z: number;
  width: number; height: number; depth: number;
  /** Roof ridges run along x. A turned roof runs along z. */
  turned: boolean;
  facade: Facade;
  /** Drawn in the building's roofing instead of its wall material. */
  isRoofing: boolean;
}

const TOWER_HEIGHT = 13;
const TOWER_MIN_SIDE = 2.6;
const DETAIL_MIN_SIDE = 1.6;

export function formOf({ path, height, width, depth }: Building): Form {
  if (isIncidental(path)) return 'plain';
  if (!isCode(path)) return languageOf(path) === 'Other' ? 'plain' : 'shed';
  if (isTest(path)) return 'hall';
  return height >= TOWER_HEIGHT && Math.min(width, depth) >= TOWER_MIN_SIDE ? 'tower' : 'block';
}

/** A stable number from 0 to 1 per path and purpose, so the same file always gets the same building. */
export function chance(path: string, purpose: number): number {
  let hash = 0x811c9dc5 ^ purpose;
  for (let i = 0; i < path.length; i += 1) hash = Math.imul(hash ^ path.charCodeAt(i), 0x01000193);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  return ((hash ^ (hash >>> 13)) >>> 0) / 2 ** 32;
}

export function partsOf(building: Building, owner: number): Part[] {
  const box = (part: Partial<Part>): Part => ({
    owner, shape: 'box', x: 0, y: 0, z: 0, width: building.width, height: building.height, depth: building.depth, turned: false, facade: FACADES[formOf(building)], isRoofing: false, ...part,
  });
  switch (formOf(building)) {
    case 'plain': return [box({})];
    case 'shed': return withRoof(building, box, 'gable', 0.42);
    case 'hall': return withRoof(building, box, 'vault', 0.34);
    case 'block': return block(building, box);
    case 'tower': return tower(building, box);
  }
}

type MakePart = (part: Partial<Part>) => Part;

function withRoof({ width, depth, height }: Building, box: MakePart, shape: PartShape, pitch: number): Part[] {
  const rise = Math.min(Math.min(width, depth) * pitch, height * 0.5);
  const eaves = height - rise;
  return [
    box({ height: eaves }),
    box({ shape, y: eaves, height: rise, turned: depth > width, facade: 'blank', isRoofing: true }),
  ];
}

function block(building: Building, box: MakePart): Part[] {
  const { path, width, depth, height } = building;
  if (Math.min(width, depth) < DETAIL_MIN_SIDE) return [box({})];
  const hasWing = chance(path, 1) < 0.4 && height > 3;
  if (!hasWing) return [box({}), rooftopUnit(building, box, height, width, depth, 0, 0)];

  // A main volume with a lower wing, split along the longer side.
  const share = 0.58 + chance(path, 2) * 0.12;
  const side = chance(path, 3) < 0.5 ? -1 : 1;
  const wingHeight = height * (0.55 + chance(path, 4) * 0.2);
  if (width >= depth) {
    const main = width * share;
    const x = (side * (width - main)) / 2;
    return [
      box({ width: main, x }),
      box({ width: width - main, x: (-side * main) / 2, height: wingHeight }),
      rooftopUnit(building, box, height, main, depth, x, 0),
    ];
  }
  const main = depth * share;
  const z = (side * (depth - main)) / 2;
  return [
    box({ depth: main, z }),
    box({ depth: depth - main, z: (-side * main) / 2, height: wingHeight }),
    rooftopUnit(building, box, height, width, main, 0, z),
  ];
}

function tower(building: Building, box: MakePart): Part[] {
  const { path, width, depth, height } = building;
  const lean = { x: Math.round(chance(path, 5) * 2 - 1), z: Math.round(chance(path, 6) * 2 - 1) };
  const first = height * (0.36 + chance(path, 7) * 0.16);
  const second = height * (0.7 + chance(path, 8) * 0.12);
  const tier = (share: number, y: number, top: number): Part => box({
    width: width * share,
    depth: depth * share,
    x: (lean.x * width * (1 - share)) / 3,
    z: (lean.z * depth * (1 - share)) / 3,
    y,
    height: top - y,
  });
  const crown = tier(0.58, second, height);
  return [
    tier(1, 0, first),
    tier(0.79, first, second),
    crown,
    rooftopUnit(building, box, height, crown.width, crown.depth, crown.x, crown.z),
  ];
}

/** Lift housing or plant room. It stands on top, so it is left out of what height means. */
function rooftopUnit({ path }: Building, box: MakePart, roof: number, width: number, depth: number, x: number, z: number): Part {
  const size = 0.26 + chance(path, 9) * 0.14;
  return box({
    width: width * size,
    depth: depth * (0.6 - size),
    x: x + width * (chance(path, 10) - 0.5) * 0.4,
    z: z + depth * (chance(path, 11) - 0.5) * 0.4,
    y: roof,
    height: Math.min(0.9, 0.3 + roof * 0.05),
    facade: 'blank',
  });
}
