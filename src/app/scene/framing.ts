import { MathUtils, Vector3 } from 'three';
import type { Building } from '../../core/types.ts';
import type { CityModel } from '../state/cityModel.ts';
import type { Frame } from './frame.ts';
import { BOARD, WATER_LEVEL, baseOf } from './scale.ts';

export interface Shot { target: Vector3; offset: Vector3 }

const UP = new Vector3(0, 1, 0);
const ANGLES = { landscape: { polar: 55, azimuth: 32 }, portrait: { polar: 36, azimuth: 7 } };
/** Air between the city and the edges of the free area. */
const MARGIN = 0.97;
const ROUNDS = 12;

/** Everything that has to stay in the picture for the overview: the island's corners and every roof. */
export function outlineOf(city: CityModel): Vector3[] {
  const { width, depth, buildings } = city.layout;
  const x = width / 2 + BOARD.margin;
  const z = depth / 2 + BOARD.margin;
  const points = [-1, 1].flatMap((side) => [-1, 1].flatMap((end) => [
    new Vector3(side * (x - BOARD.corner), WATER_LEVEL, end * z),
    new Vector3(side * x, WATER_LEVEL, end * (z - BOARD.corner)),
  ]));
  return [...points, ...cornersOf(city, buildings)];
}

/** Top and bottom corners of the given buildings. */
export function cornersOf(city: CityModel, buildings: readonly Building[]): Vector3[] {
  return buildings.flatMap((building) => {
    const base = baseOf(city, building.path);
    return [-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [base, base + building.height].map((y) =>
      new Vector3(building.x + (x * building.width) / 2, y, building.z + (z * building.depth) / 2))));
  });
}

/** The closest view, but no closer than `nearest`, that keeps the whole outline inside the free area and centred in it. */
export function frameOutline(outline: readonly Vector3[], fov: number, size: { width: number; height: number }, frame: Frame, nearest = 0): Shot {
  const freeWidth = Math.max(120, size.width - frame.left - frame.right);
  const freeHeight = Math.max(120, size.height - frame.top - frame.bottom);
  const angles = freeWidth < freeHeight ? ANGLES.portrait : ANGLES.landscape;
  const direction = new Vector3().setFromSphericalCoords(1, MathUtils.degToRad(angles.polar), MathUtils.degToRad(angles.azimuth));
  const right = UP.clone().cross(direction).normalize();
  const up = direction.clone().cross(right);
  const tangent = Math.tan(MathUtils.degToRad(fov / 2));
  const limitX = ((tangent * freeWidth) / size.height) * MARGIN;
  const limitY = ((tangent * freeHeight) / size.height) * MARGIN;

  const target = new Vector3();
  let distance = 300;
  // Perspective makes size and centre depend on each other, so both are refined together.
  for (let round = 0; round < ROUNDS; round += 1) {
    let [left, rightmost, bottom, top] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const point of outline) {
      const relative = point.clone().sub(target);
      const away = Math.max(1, distance - relative.dot(direction));
      const x = relative.dot(right) / away;
      const y = relative.dot(up) / away;
      left = Math.min(left, x);
      rightmost = Math.max(rightmost, x);
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
    }
    target.addScaledVector(right, ((left + rightmost) / 2) * distance).addScaledVector(up, ((bottom + top) / 2) * distance);
    // Bounded every round: a small subject would otherwise pull the camera into itself and throw the centre off.
    distance = Math.max(nearest, distance * Math.max((rightmost - left) / (2 * limitX), (top - bottom) / (2 * limitY)));
  }
  // Orbiting feels right only around a point on the ground.
  const toGround = target.y / direction.y;
  return { target: target.addScaledVector(direction, -toGround), offset: direction.multiplyScalar(distance + toGround) };
}
