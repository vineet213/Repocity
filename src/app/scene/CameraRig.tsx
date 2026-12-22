import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { MathUtils, Spherical, Vector3, type Box3, type PerspectiveCamera } from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { useReducedMotion } from '../lib/useMediaQuery.ts';
import type { CityModel } from '../state/cityModel.ts';
import { endOpening, useAmbience } from '../state/ambience.ts';
import { useApp, type ViewMove } from '../state/store.ts';
import { frameFor } from './frame.ts';
import { cornersOf, frameOutline, outlineOf, type Shot } from './framing.ts';
import { boundsOf } from './scale.ts';

const FLIGHT_SECONDS = 0.9;
/** Closest automatic view, as a share of the overview's distance. */
const NEAREST_SHARE = 0.42;
const OPENING_SECONDS = 4.8;
const ARRIVAL_SECONDS = 1.8;
const NUDGE_SECONDS = 0.25;
const UP = new Vector3(0, 1, 0);

interface Flight { from: Shot; to: Shot; startedAt: number | null; seconds: number; isOpening?: boolean }

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

interface Props { city: CityModel; selected: string | null; focus: readonly string[] | null;
  /** True while the camera shows the overview rather than something the visitor chose. */
  isHome: RefObject<boolean>;
}

export function CameraRig({ city, selected, focus, isHome }: Props) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const domElement = useThree((state) => state.gl.domElement);
  const size = useThree((state) => state.size);
  const invalidate = useThree((state) => state.invalidate);
  const insets = useApp((state) => state.insets);
  const isIntroduced = useApp((state) => state.isIntroduced);
  const view = useApp((state) => state.view);
  const reducedMotion = useReducedMotion();

  const bounds = useMemo(() => boundsOf(city), [city]);
  const outline = useMemo(() => outlineOf(city), [city]);
  const controls = useRef<MapControls | null>(null);
  const flight = useRef<Flight | null>(null);
  const shift = useRef({ x: 0, y: 0 });

  const frame = useMemo(() => frameFor(size, insets, isIntroduced), [size, insets, isIntroduced]);
  const homeShot = (): Shot => frameOutline(outline, camera.fov, size, frame);

  useEffect(() => {
    const map = new MapControls(camera, domElement);
    controls.current = map;
    map.maxPolarAngle = MathUtils.degToRad(80);
    map.enableDamping = !reducedMotion;
    const keepInsideCity = (): void => {
      const inside = map.target.clone().clamp(bounds.min, bounds.max);
      camera.position.add(inside.clone().sub(map.target));
      map.target.copy(inside);
      invalidate();
    };
    const takeOver = (): void => {
      flight.current = null;
      isHome.current = false;
    };
    map.addEventListener('change', keepInsideCity);
    map.addEventListener('start', takeOver);
    return () => {
      map.dispose();
      controls.current = null;
    };
  }, [camera, domElement, bounds, invalidate, reducedMotion, isHome]);

  const fly = (to: Shot, seconds: number): void => {
    const map = controls.current;
    if (!map) return;
    if (seconds === 0 || reducedMotion) {
      flight.current = null;
      map.target.copy(to.target);
      camera.position.copy(to.target).add(to.offset);
      map.update();
    } else {
      flight.current = { from: { target: map.target.clone(), offset: camera.position.clone().sub(map.target) }, to, startedAt: null, seconds };
    }
    invalidate();
  };

  const flyHome = (seconds: number): void => {
    isHome.current = true;
    if (flight.current?.isOpening) flight.current.to = homeShot();
    else fly(homeShot(), seconds);
  };

  /** Comes down from high above and off to one side. */
  const flyIn = (): void => {
    const home = homeShot();
    const start = new Spherical().setFromVector3(home.offset);
    start.set(start.radius * 1.9, MathUtils.degToRad(16), start.theta + MathUtils.degToRad(62));
    isHome.current = true;
    fly({ target: home.target, offset: new Vector3().setFromSpherical(start) }, 0);
    fly(home, OPENING_SECONDS);
    if (flight.current) flight.current.isOpening = true;
  };

  /** A shorter approach for every city after the first. */
  const glideIn = (): void => {
    const home = homeShot();
    const start = home.offset.clone().applyAxisAngle(UP, MathUtils.degToRad(16)).multiplyScalar(1.22);
    isHome.current = true;
    fly({ target: home.target, offset: start }, 0);
    fly(home, ARRIVAL_SECONDS);
  };

  // A new city starts from its overview.
  useEffect(() => {
    const map = controls.current;
    if (!map) return;
    const distance = homeShot().offset.length();
    map.minDistance = 9;
    map.maxDistance = distance * 1.7;
    camera.near = 0.5;
    camera.far = distance * 8;
    camera.updateProjectionMatrix();
    if (useAmbience.getState().isOpening) flyIn();
    else glideIn();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new city resets the camera
  }, [city]);

  // Any input cuts the opening short.
  useEffect(() => useAmbience.subscribe(({ isOpening }) => {
    if (isOpening || !flight.current?.isOpening) return;
    flight.current = null;
    flyHome(FLIGHT_SECONDS / 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resubscribes when the shot it would fly to changes
  }), [outline, size, frame]);

  // The overview follows the window and the panels until someone moves the camera.
  useEffect(() => {
    if (isHome.current) flyHome(FLIGHT_SECONDS / 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the free screen area only
  }, [size, frame]);

  // A stop or a selection is framed together with everything it is about, never closer than the neighbourhood around it.
  const targetKey = focus?.join('\n') ?? selected;
  useEffect(() => {
    if (targetKey === null) return;
    const paths = focus ?? (selected ? [selected, ...city.graph.importsOf(selected), ...city.graph.importedBy(selected)] : []);
    const buildings = paths.map((path) => city.buildings.get(path)).filter((building) => building !== undefined);
    if (buildings.length === 0) {
      flyHome(FLIGHT_SECONDS);
      return;
    }
    isHome.current = false;
    const home = homeShot().offset.length();
    const shot = frameOutline(cornersOf(city, buildings), camera.fov, size, frame, home * NEAREST_SHARE);
    fly(shot, FLIGHT_SECONDS);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- flies once per new subject, and again when a panel or the window changes the free area
  }, [targetKey, city, frame]);

  const handledView = useRef(view.sequence);
  useEffect(() => {
    const map = controls.current;
    if (view.sequence === handledView.current || !map) return;
    handledView.current = view.sequence;
    if (view.move === 'home') {
      flyHome(FLIGHT_SECONDS);
      return;
    }
    isHome.current = false;
    const start = flight.current?.to ?? { target: map.target, offset: camera.position.clone().sub(map.target) };
    fly(nudge(start, view.move, map, bounds), NUDGE_SECONDS);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per command
  }, [view]);

  useFrame((_, delta) => {
    const map = controls.current;
    if (!map) return;
    const step = Math.min(delta, 0.1);

    if (flight.current) {
      const { from, to, seconds } = flight.current;
      // Timed from its first frame, so a slow device skips frames instead of flying slowly.
      flight.current.startedAt ??= performance.now();
      const t = Math.min(1, (performance.now() - flight.current.startedAt) / 1000 / seconds);
      const eased = easeInOut(t);
      map.target.lerpVectors(from.target, to.target, eased);
      camera.position.copy(map.target).add(from.offset.clone().lerp(to.offset, eased));
      if (t === 1) {
        flight.current = null;
        endOpening();
      }
      invalidate();
    }
    map.update();

    // Slides the picture into the part of the screen that panels leave free.
    const goal = { x: (frame.right - frame.left) / 2, y: (frame.bottom - frame.top) / 2 };
    const blend = reducedMotion ? 1 : 1 - Math.exp(-step * 10);
    shift.current.x += (goal.x - shift.current.x) * blend;
    shift.current.y += (goal.y - shift.current.y) * blend;
    const isSettled = Math.abs(goal.x - shift.current.x) + Math.abs(goal.y - shift.current.y) < 0.5;
    if (isSettled) shift.current = goal;
    else invalidate();
    camera.setViewOffset(size.width, size.height, shift.current.x, shift.current.y, size.width, size.height);
  }, -1);

  return null;
}

/** One press of a zoom button or an arrow key. */
function nudge(start: Shot, move: Exclude<ViewMove, 'home'>, map: MapControls, bounds: Box3): Shot {
  const target = start.target.clone();
  const offset = start.offset.clone();
  const distance = offset.length();
  const forward = offset.clone().setY(0).normalize().negate();
  const right = forward.clone().cross(UP);
  const stride = distance * 0.14;
  switch (move) {
    case 'closer': offset.setLength(Math.max(map.minDistance, distance * 0.7)); break;
    case 'further': offset.setLength(Math.min(map.maxDistance, distance * 1.4)); break;
    case 'left': target.addScaledVector(right, -stride); break;
    case 'right': target.addScaledVector(right, stride); break;
    case 'forward': target.addScaledVector(forward, stride); break;
    case 'back': target.addScaledVector(forward, -stride); break;
    case 'turn-left': offset.applyAxisAngle(UP, -Math.PI / 10); break;
    case 'turn-right': offset.applyAxisAngle(UP, Math.PI / 10); break;
  }
  return { target: target.clamp(bounds.min, bounds.max), offset };
}
