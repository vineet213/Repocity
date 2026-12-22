import type { Color, WebGLProgramParametersWithUniforms } from 'three';
import { createLightState } from './lightCycle.ts';

/** Shared by every material, so moving the time dial only updates numbers and never rebuilds or repaints anything. */
export function createAtmosphere({ lamp, glass }: { lamp: Color; glass: Color }) {
  const light = createLightState();
  return {
    light,
    uniforms: {
      uLampColor: { value: lamp },
      uGlass: { value: glass },
      /** Seconds of ambient motion. Stands still when nothing should move. */
      uClock: { value: 0 },
      uSunDirection: { value: light.sunDirection },
      uSunColor: { value: light.sun },
      uZenith: { value: light.zenith },
      uHorizon: { value: light.horizon },
      uTint: { value: light.tint },
      uSunStrength: { value: 0 },
      uLamps: { value: 0 },
      uGlint: { value: 0 },
    },
  };
}
export type Atmosphere = ReturnType<typeof createAtmosphere>;

export const SKY_GLSL = `
  uniform float uClock;
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uTint;
  uniform float uSunStrength;
  uniform float uLamps;
  uniform float uGlint;

  vec3 skyAt(vec3 direction) {
    float height = max(direction.y, 0.0);
    vec3 sky = mix(uHorizon, uZenith, smoothstep(0.0, 0.62, pow(height, 0.7)));
    float towardsSun = max(dot(direction, uSunDirection), 0.0);
    return sky + uSunColor * uSunStrength * (pow(towardsSun, 6.0) * 0.06 + pow(towardsSun, 900.0) * 0.6);
  }

  float noiseHash(vec2 cell) {
    return fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
  }
  float smoothNoise(vec2 at) {
    vec2 cell = floor(at);
    vec2 part = fract(at);
    part = part * part * (3.0 - 2.0 * part);
    return mix(
      mix(noiseHash(cell), noiseHash(cell + vec2(1.0, 0.0)), part.x),
      mix(noiseHash(cell + vec2(0.0, 1.0)), noiseHash(cell + vec2(1.0, 1.0)), part.x), part.y);
  }
  /** Shade of clouds drifting over the island. */
  float cloudShade(vec2 ground) {
    vec2 at = ground * 0.016 + vec2(uClock * 0.012, uClock * 0.005);
    float cloud = smoothNoise(at) * 0.65 + smoothNoise(at * 2.3 + 7.0) * 0.35;
    return 1.0 - 0.38 * smoothstep(0.52, 0.72, cloud);
  }`;

/** Gives a Lambert material the shared sky, cloud shadows and night tint, plus `vWorld` in its fragment shader. */
export function withAtmosphere(shader: WebGLProgramParametersWithUniforms, { uniforms }: Atmosphere): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
      varying vec3 vWorld;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vec4 atmospherePosition = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        atmospherePosition = instanceMatrix * atmospherePosition;
      #endif
      vWorld = (modelMatrix * atmospherePosition).xyz;`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      varying vec3 vWorld;
      ${SKY_GLSL}`)
    .replace('#include <alphamap_fragment>', `diffuseColor.rgb *= uTint;
      #include <alphamap_fragment>`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.directDiffuse *= cloudShade(vWorld.xz);`);
}
