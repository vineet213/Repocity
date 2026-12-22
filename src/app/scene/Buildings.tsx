import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, Vector3, type MeshLambertMaterial } from 'three';
import { useReducedMotion } from '../lib/useMediaQuery.ts';
import type { CityModel, PullModel } from '../state/cityModel.ts';
import { useAmbience } from '../state/ambience.ts';
import { useReplay, type Timeline } from '../state/replay.ts';
import { useApp } from '../state/store.ts';
import { chance, partsOf, type Part, type PartShape } from './buildingForm.ts';
import { fullyGrown, replayAt, riseAt, riseSeconds, type Growth } from './growth.ts';
import { lookOf, type Emphasis, type Scenery } from './palette.ts';
import { createPartGeometry } from './partGeometry.ts';
import type { Atmosphere } from './atmosphere.ts';
import { createFacadeMaterial, FACADE } from './facadeMaterial.ts';
import { baseOf } from './scale.ts';

/** Wall colour, glow, share of windows lit, roof colour. */
const CHANNELS = 8;
const DRAG_TOLERANCE_PIXELS = 6;
const SHAPES: readonly PartShape[] = ['box', 'gable', 'vault'];

/** One instanced mesh per shape. `parts[i]` is instance `i`. */
interface Batch { mesh: InstancedMesh; parts: Part[]; lights: InstancedBufferAttribute }

interface Props { city: CityModel; pull: PullModel | null; emphasis: Emphasis; scenery: Scenery; atmosphere: Atmosphere }

export function Buildings({ city, pull, emphasis, scenery, atmosphere }: Props) {
  const invalidate = useThree((state) => state.invalidate);
  const gl = useThree((state) => state.gl);
  const reducedMotion = useReducedMotion();
  const { buildings } = city.layout;

  const material = useMemo(() => createFacadeMaterial(atmosphere), [atmosphere]);
  useEffect(() => () => material.dispose(), [material]);

  const batches = useMemo(() => createBatches(city, material), [city, material]);
  useEffect(() => () => {
    for (const { mesh } of batches) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
  }, [batches]);

  const rise = useRef<{ startedAt: number | null; done: boolean; isOpening: boolean }>({ startedAt: null, done: true, isOpening: false });
  const replayed = useRef<{ timeline: Timeline | null; position: number }>({ timeline: null, position: 1 });
  useEffect(() => useReplay.subscribe(() => invalidate()), [invalidate]);
  const paint = useRef({ current: new Float32Array(0), target: new Float32Array(0), settled: true });

  useLayoutEffect(() => {
    // Bounds come from the finished city, so pointer hits work during and after the rise.
    writeHeights(batches, city, fullyGrown(buildings.length));
    for (const { mesh } of batches) mesh.computeBoundingSphere();
    rise.current = { startedAt: null, done: reducedMotion, isOpening: useAmbience.getState().isOpening };
    if (!reducedMotion) writeHeights(batches, city, riseAt(city, 0, false));
    paint.current = { current: new Float32Array(0), target: new Float32Array(0), settled: true };
    gl.shadowMap.needsUpdate = true;
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the entrance plays once per city, not when a preference changes
  }, [batches]);

  useLayoutEffect(() => {
    const target = new Float32Array(buildings.length * CHANNELS);
    buildings.forEach((building, index) => {
      const { wall, roof, glow, lit } = lookOf(building, city, pull, emphasis, scenery);
      target.set([wall.r, wall.g, wall.b, glow, lit, roof.r, roof.g, roof.b], index * CHANNELS);
    });
    const isInstant = reducedMotion || paint.current.current.length !== target.length;
    paint.current = { current: isInstant ? target.slice() : paint.current.current, target, settled: false };
    invalidate();
  }, [buildings, city, pull, emphasis, scenery, reducedMotion, invalidate]);

  useFrame((_, delta) => {
    const step = Math.min(delta, 0.1);
    if (!rise.current.done) {
      // Timed from its first frame, so a slow device skips frames instead of rising slowly.
      rise.current.startedAt ??= performance.now();
      const elapsed = (performance.now() - rise.current.startedAt) / 1000;
      const { isOpening } = rise.current;
      // Any input ends the opening, and with it the slow rise.
      rise.current.done = elapsed >= riseSeconds(isOpening) || (isOpening && !useAmbience.getState().isOpening);
      writeHeights(batches, city, rise.current.done ? fullyGrown(buildings.length) : riseAt(city, elapsed, isOpening));
      gl.shadowMap.needsUpdate = true;
    }
    const { timeline, position } = useReplay.getState();
    if (timeline !== replayed.current.timeline || position !== replayed.current.position) {
      replayed.current = { timeline, position };
      rise.current.done = true;
      writeHeights(batches, city, timeline ? replayAt(city, timeline, position) : fullyGrown(buildings.length));
      gl.shadowMap.needsUpdate = true;
    }
    if (!paint.current.settled) {
      paint.current.settled = approach(paint.current.current, paint.current.target, 1 - Math.exp(-step * 12));
      writeColors(batches, paint.current.current);
    }
    if (!rise.current.done || !paint.current.settled) invalidate();
  });

  return batches.map(({ mesh, parts }) => {
    const pathAt = ({ instanceId }: ThreeEvent<MouseEvent>): string | null =>
      buildings[parts[instanceId ?? -1]?.owner ?? -1]?.path ?? null;
    return (
      <primitive
        key={mesh.uuid}
        object={mesh}
        // Disposed above, together with its geometry.
        dispose={null}
        onPointerMove={(event: ThreeEvent<PointerEvent>) => {
          event.stopPropagation();
          if (event.pointerType === 'touch' || event.buttons !== 0) return;
          const hovered = pathAt(event);
          if (useApp.getState().hovered !== hovered) useApp.setState({ hovered });
        }}
        onPointerOut={() => useApp.setState({ hovered: null })}
        onClick={(event: ThreeEvent<MouseEvent>) => {
          event.stopPropagation();
          if (event.delta <= DRAG_TOLERANCE_PIXELS) useApp.getState().select(pathAt(event));
        }}
      />
    );
  });
}

function createBatches(city: CityModel, material: MeshLambertMaterial): Batch[] {
  const { buildings } = city.layout;
  const allParts = buildings.flatMap(partsOf);
  return SHAPES.flatMap((shape): Batch[] => {
    const parts = allParts.filter((part) => part.shape === shape);
    if (parts.length === 0) return [];
    const geometry = createPartGeometry(shape);
    const traits = new Float32Array(parts.flatMap(({ owner, facade, y }) => [chance(buildings[owner]?.path ?? '', 0), FACADE[facade], y]));
    const lights = new InstancedBufferAttribute(new Float32Array(parts.length * 2), 2).setUsage(DynamicDrawUsage);
    geometry.setAttribute('traits', new InstancedBufferAttribute(traits, 3));
    geometry.setAttribute('lights', lights);
    const mesh = new InstancedMesh(geometry, material, parts.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return [{ mesh, parts, lights }];
  });
}

function writeHeights(batches: readonly Batch[], city: CityModel, growth: Growth): void {
  const matrix = new Matrix4();
  const size = new Vector3();
  for (const { mesh, parts } of batches) {
    parts.forEach((part, index) => {
      const building = city.layout.buildings[part.owner];
      if (!building) return;
      const grown = growth[part.owner] ?? 1;
      // A building that is not there yet has no size at all, so it leaves an empty plot rather than a coloured plate.
      if (grown <= 0) {
        mesh.setMatrixAt(index, matrix.makeScale(0, 0, 0));
        return;
      }
      const height = part.height * grown;
      if (part.turned) matrix.makeRotationY(Math.PI / 2).scale(size.set(part.depth, height, part.width));
      else matrix.makeScale(part.width, height, part.depth);
      matrix.setPosition(building.x + part.x, baseOf(city, building.path) + part.y * grown, building.z + part.z);
      mesh.setMatrixAt(index, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Moves every value part of the way. True once they have all arrived. */
function approach(current: Float32Array, target: Float32Array, share: number): boolean {
  let furthest = 0;
  for (let i = 0; i < target.length; i += 1) {
    const gap = (target[i] ?? 0) - (current[i] ?? 0);
    furthest = Math.max(furthest, Math.abs(gap));
    current[i] = (current[i] ?? 0) + gap * share;
  }
  if (furthest >= 0.004) return false;
  current.set(target);
  return true;
}

function writeColors(batches: readonly Batch[], values: Float32Array): void {
  const color = new Color();
  for (const { mesh, parts, lights } of batches) {
    parts.forEach(({ owner, isRoofing }, index) => {
      const at = owner * CHANNELS;
      mesh.setColorAt(index, color.fromArray(values, isRoofing ? at + 5 : at));
      lights.setXY(index, values[at + 3] ?? 0, values[at + 4] ?? 0);
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    lights.needsUpdate = true;
  }
}
