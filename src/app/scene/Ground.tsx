import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  BoxGeometry, Color, CylinderGeometry, ExtrudeGeometry, IcosahedronGeometry, Matrix4, MeshLambertMaterial, PlaneGeometry, Shape, Vector3,
  type BufferGeometry, type InstancedMesh, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CityModel } from '../state/cityModel.ts';
import { createContactMaterial, createPoolMaterial } from './decalMaterial.ts';
import { withAtmosphere, type Atmosphere } from './atmosphere.ts';
import { createIslandMaterial, createSlabMaterial } from './groundMaterial.ts';
import { slabColor, type Scenery } from './palette.ts';
import { BOARD, baseOf, slabTop } from './scale.ts';
import { planLamps, planTrees } from './streetPlan.ts';
import { Water } from './Water.tsx';

const CONTACT_MARGIN = 0.9;
/** Keeps flat overlays from fighting with the surface below them. */
const LIFT = 0.02;

interface Props { city: CityModel; scenery: Scenery; atmosphere: Atmosphere }

export function Ground(props: Props) {
  const { city, atmosphere } = props;
  const half = useMemo(() => new Vector3(city.layout.width / 2 + BOARD.margin, city.layout.depth / 2 + BOARD.margin, BOARD.corner), [city]);
  const skyline = useMemo(() => {
    const heights = city.layout.buildings.map((building) => building.height).sort((a, b) => b - a);
    return heights[Math.floor(heights.length * 0.15)] ?? 0;
  }, [city]);
  return (
    <>
      <Water atmosphere={atmosphere} half={half} skyline={skyline} />
      <Island {...props} half={half} />
      <Slabs {...props} />
      <ContactShade {...props} />
      <Trees {...props} />
      <StreetLight {...props} />
    </>
  );
}

function useDisposable<T extends BufferGeometry | Material>(resource: T): T {
  useEffect(() => () => resource.dispose(), [resource]);
  return resource;
}

function Island({ scenery, atmosphere, half }: Props & { half: Vector3 }) {
  const geometry = useDisposable(useMemo(() => {
    const { bevel, thickness } = BOARD;
    const [x, z, corner] = [half.x - bevel, half.y - bevel, half.z];
    const outline = new Shape()
      .moveTo(-x + corner, -z).lineTo(x - corner, -z).lineTo(x, -z + corner).lineTo(x, z - corner)
      .lineTo(x - corner, z).lineTo(-x + corner, z).lineTo(-x, z - corner).lineTo(-x, -z + corner).closePath();
    return new ExtrudeGeometry(outline, { depth: thickness - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 })
      .rotateX(-Math.PI / 2)
      .translate(0, bevel - thickness, 0);
  }, [half]));
  const material = useDisposable(useMemo(() => createIslandMaterial(atmosphere, half), [atmosphere, half]));
  return <mesh geometry={geometry} material={material} material-color={scenery.street} castShadow receiveShadow />;
}

/** One raised slab per folder. The top level is the island itself. */
function Slabs({ city, scenery, atmosphere }: Props) {
  const mesh = useRef<InstancedMesh>(null);
  const invalidate = useThree((state) => state.invalidate);
  const slabs = useMemo(() => city.layout.districts.filter(({ level }) => level > 0), [city]);
  const geometry = useDisposable(useMemo(() => new BoxGeometry(1, 1, 1).translate(0, -0.5, 0), []));
  const material = useDisposable(useMemo(() => createSlabMaterial(atmosphere), [atmosphere]));
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const matrix = new Matrix4();
    for (const [index, { x, z, width, depth, level }] of slabs.entries()) {
      const top = slabTop(level);
      mesh.current.setMatrixAt(index, matrix.makeScale(width, top - slabTop(level - 1), depth).setPosition(x, top, z));
      mesh.current.setColorAt(index, slabColor(scenery, level));
    }
    refresh(mesh.current);
    invalidate();
  }, [city, slabs, scenery, invalidate]);
  if (slabs.length === 0) return null;
  return <instancedMesh key={slabs.length} ref={mesh} args={[geometry, material, slabs.length]} castShadow receiveShadow />;
}

function ContactShade({ city, scenery }: Props) {
  const mesh = useRef<InstancedMesh>(null);
  const { buildings } = city.layout;
  const geometry = useDisposable(useMemo(() => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []));
  const material = useDisposable(useMemo(() => createContactMaterial(scenery.shade, 0.4, CONTACT_MARGIN), [scenery]));
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const matrix = new Matrix4();
    for (const [index, { path, x, z, width, depth }] of buildings.entries()) {
      matrix.makeScale(width + 2 * CONTACT_MARGIN, 1, depth + 2 * CONTACT_MARGIN).setPosition(x, baseOf(city, path) + LIFT, z);
      mesh.current.setMatrixAt(index, matrix);
    }
    refresh(mesh.current);
  }, [city, buildings]);
  return <instancedMesh key={buildings.length} ref={mesh} args={[geometry, material, buildings.length]} raycast={() => null} />;
}

function Trees({ city, scenery, atmosphere }: Props) {
  const mesh = useRef<InstancedMesh>(null);
  const spots = useMemo(() => planTrees(city), [city]);
  const geometry = useDisposable(useMemo(() => {
    const crown = new IcosahedronGeometry(0.42, 1).translate(0, 0.95, 0);
    const trunk = new CylinderGeometry(0.05, 0.05, 0.6, 5).translate(0, 0.3, 0).toNonIndexed();
    const tree = mergeGeometries([crown, trunk]);
    crown.dispose();
    trunk.dispose();
    return tree;
  }, []));
  const material = useDisposable(useMemo(() => {
    const foliage = new MeshLambertMaterial();
    foliage.onBeforeCompile = (shader) => withAtmosphere(shader, atmosphere);
    return foliage;
  }, [atmosphere]));
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const matrix = new Matrix4();
    const color = new Color();
    for (const [index, { x, z, size, isRaised, shade }] of spots.entries()) {
      mesh.current.setMatrixAt(index, matrix.makeScale(size, size, size).setPosition(x, isRaised ? slabTop(1) : 0, z));
      mesh.current.setColorAt(index, color.copy(scenery.tree).lerp(scenery.treeLight, shade));
    }
    refresh(mesh.current);
  }, [spots, scenery]);
  if (spots.length === 0) return null;
  return <instancedMesh key={spots.length} ref={mesh} args={[geometry, material, spots.length]} castShadow receiveShadow raycast={() => null} />;
}

function StreetLight({ city, scenery, atmosphere }: Props) {
  const mesh = useRef<InstancedMesh>(null);
  const spots = useMemo(() => planLamps(city), [city]);
  const geometry = useDisposable(useMemo(() => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []));
  const material = useDisposable(useMemo(() => createPoolMaterial(scenery.lamp, 0.4, atmosphere.uniforms.uLamps), [scenery, atmosphere]));
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const matrix = new Matrix4();
    for (const [index, { x, z, size }] of spots.entries()) {
      mesh.current.setMatrixAt(index, matrix.makeScale(size, 1, size).setPosition(x, slabTop(1) + 2 * LIFT, z));
    }
    refresh(mesh.current);
  }, [city, spots]);
  if (spots.length === 0) return null;
  return <instancedMesh key={spots.length} ref={mesh} args={[geometry, material, spots.length]} raycast={() => null} />;
}

function refresh(mesh: InstancedMesh): void {
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
}
