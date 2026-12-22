import { Color, MathUtils, Vector3 } from 'three';

/** The sky and light at one moment. Colours come from styles/tokens.css, named after the keyframe. */
interface Keyframe {
  at: number;
  name: 'morning' | 'midday' | 'golden' | 'dusk' | 'blue' | 'night';
  /** Degrees. Azimuth 0 is towards the default camera's near side, negative is to its left. */
  azimuth: number;
  elevation: number;
  sunStrength: number;
  fillStrength: number;
  /** 0 to 1: how far the windows and street lamps have come on. */
  lamps: number;
  /** How strongly windows facing the sun flash. */
  glint: number;
}

const KEYFRAMES: readonly Keyframe[] = [
  { at: 0, name: 'morning', azimuth: 58, elevation: 24, sunStrength: 2.7, fillStrength: 2, lamps: 0, glint: 0.5 },
  { at: 0.22, name: 'midday', azimuth: 14, elevation: 55, sunStrength: 2.8, fillStrength: 1.9, lamps: 0, glint: 0.15 },
  { at: 0.5, name: 'golden', azimuth: -52, elevation: 25, sunStrength: 3.4, fillStrength: 2.35, lamps: 0.04, glint: 1 },
  { at: 0.7, name: 'dusk', azimuth: -66, elevation: 9, sunStrength: 2.4, fillStrength: 1.9, lamps: 0.45, glint: 0.7 },
  { at: 0.82, name: 'blue', azimuth: -70, elevation: 7, sunStrength: 0.12, fillStrength: 1.9, lamps: 0.8, glint: 0 },
  { at: 0.86, name: 'blue', azimuth: -42, elevation: 48, sunStrength: 0.12, fillStrength: 1.9, lamps: 0.88, glint: 0 },
  { at: 1, name: 'night', azimuth: -42, elevation: 48, sunStrength: 0.9, fillStrength: 1.9, lamps: 1, glint: 0 },
];

const COLORS = ['sun', 'fill', 'bounce', 'zenith', 'horizon', 'water', 'tint'] as const;
type LightColors = Record<(typeof COLORS)[number], Color>;

export interface LightState extends LightColors {
  sunDirection: Vector3;
  sunStrength: number;
  fillStrength: number;
  lamps: number;
  glint: number;
}

const cache = new Map<string, LightColors>();
function colorsOf(name: Keyframe['name']): LightColors {
  let colors = cache.get(name);
  if (!colors) {
    const style = getComputedStyle(document.documentElement);
    colors = Object.fromEntries(COLORS.map((color) => [color, new Color(style.getPropertyValue(`--${name}-${color}`).trim())])) as LightColors;
    cache.set(name, colors);
  }
  return colors;
}

export function createLightState(): LightState {
  const colors = Object.fromEntries(COLORS.map((color) => [color, new Color()])) as LightColors;
  return { ...colors, sunDirection: new Vector3(0, 1, 0), sunStrength: 0, fillStrength: 0, lamps: 0, glint: 0 };
}

/** Writes the light at `time` into `state`, blended between the keyframes around it. */
export function setLightAt(time: number, state: LightState): void {
  const next = Math.max(1, KEYFRAMES.findIndex(({ at }) => at >= time));
  const from = KEYFRAMES[next - 1];
  const to = KEYFRAMES[next];
  if (!from || !to) return;
  const t = MathUtils.clamp((time - from.at) / (to.at - from.at), 0, 1);
  const blend = (key: 'azimuth' | 'elevation' | 'sunStrength' | 'fillStrength' | 'lamps' | 'glint'): number => MathUtils.lerp(from[key], to[key], t);

  for (const color of COLORS) state[color].lerpColors(colorsOf(from.name)[color], colorsOf(to.name)[color], t);
  state.sunDirection.setFromSphericalCoords(1, MathUtils.degToRad(90 - blend('elevation')), MathUtils.degToRad(blend('azimuth')));
  state.sunStrength = blend('sunStrength');
  state.fillStrength = blend('fillStrength');
  state.lamps = blend('lamps');
  state.glint = blend('glint');
}
