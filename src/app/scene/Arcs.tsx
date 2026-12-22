import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { ConeGeometry, CylinderGeometry, Matrix4, MeshBasicMaterial, QuadraticBezierCurve3, Quaternion, Vector3, type InstancedMesh } from 'three';
import { MAX_ARCS_EACH_WAY } from '../lib/limits.ts';
import type { CityModel } from '../state/cityModel.ts';
import type { Scenery } from './palette.ts';
import { roofOf } from './scale.ts';

const SEGMENTS = 30;
const LINE_RADIUS = 0.17;
const HEAD_SIZE = new Vector3(0.65, 2, 0.65);
const UP = new Vector3(0, 1, 0);

interface ArcsProps { city: CityModel; from: readonly string[]; to: readonly string[]; dashed: boolean; scenery: Scenery }

/** Lines for the selected file: solid towards what it imports, dashed from what imports it. The arrow always points at the imported file. */
export function SelectionArcs({ city, path, scenery }: { city: CityModel; path: string; scenery: Scenery }) {
  const { from, to, self } = useMemo(() => ({
    to: city.graph.importsOf(path).slice(0, MAX_ARCS_EACH_WAY),
    from: city.graph.importedBy(path).slice(0, MAX_ARCS_EACH_WAY),
    self: [path],
  }), [city, path]);
  return (
    <>
      {to.length > 0 && <Arcs key={`out ${path}`} city={city} from={self} to={to} dashed={false} scenery={scenery} />}
      {from.length > 0 && <Arcs key={`in ${path}`} city={city} from={from} to={self} dashed scenery={scenery} />}
    </>
  );
}

function Arcs({ city, from, to, dashed, scenery }: ArcsProps) {
  const lines = useRef<InstancedMesh>(null);
  const heads = useRef<InstancedMesh>(null);
  const invalidate = useThree((state) => state.invalidate);
  const segment = useMemo(() => new CylinderGeometry(1, 1, 1, 6, 1, true), []);
  const cone = useMemo(() => new ConeGeometry(1, 1, 10).translate(0, -0.5, 0), []);
  const material = useMemo(() => new MeshBasicMaterial({ color: dashed ? scenery.arcIn : scenery.arcOut, fog: false }), [dashed, scenery]);
  useEffect(() => () => { segment.dispose(); cone.dispose(); }, [segment, cone]);
  useEffect(() => () => material.dispose(), [material]);

  const arcCount = from.length * to.length;
  useLayoutEffect(() => {
    const line = lines.current;
    const head = heads.current;
    if (!line || !head) return;
    let used = 0;
    from.flatMap((start) => to.map((end) => arcBetween(city, start, end))).forEach((curve, index) => {
      const points = curve.getSpacedPoints(SEGMENTS);
      for (let i = 0; i < SEGMENTS - 1; i += dashed ? 2 : 1) {
        const a = points[i];
        const b = points[i + 1];
        if (a && b) line.setMatrixAt(used++, spanning(a, b, LINE_RADIUS));
      }
      const pointing = new Quaternion().setFromUnitVectors(UP, curve.getTangent(1));
      head.setMatrixAt(index, new Matrix4().compose(curve.getPoint(1), pointing, HEAD_SIZE));
    });
    line.count = used;
    line.instanceMatrix.needsUpdate = true;
    head.instanceMatrix.needsUpdate = true;
    invalidate();
  }, [city, from, to, dashed, invalidate]);

  return (
    <>
      <instancedMesh ref={lines} args={[segment, material, arcCount * SEGMENTS]} frustumCulled={false} raycast={() => null} />
      <instancedMesh ref={heads} args={[cone, material, arcCount]} frustumCulled={false} raycast={() => null} />
    </>
  );
}

function arcBetween(city: CityModel, start: string, end: string): QuadraticBezierCurve3 {
  const a = roofPoint(city, start);
  const b = roofPoint(city, end);
  const peak = a.clone().lerp(b, 0.5);
  peak.y = Math.max(a.y, b.y) + a.distanceTo(b) * 0.55 + 2;
  return new QuadraticBezierCurve3(a, peak, b);
}

function roofPoint(city: CityModel, path: string): Vector3 {
  const building = city.buildings.get(path);
  return building ? roofOf(city, building) : new Vector3();
}

function spanning(a: Vector3, b: Vector3, radius: number): Matrix4 {
  const along = b.clone().sub(a);
  const length = along.length();
  return new Matrix4().compose(
    a.clone().lerp(b, 0.5),
    new Quaternion().setFromUnitVectors(UP, along.normalize()),
    new Vector3(radius, length, radius),
  );
}
