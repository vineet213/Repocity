import { useEffect, useMemo } from 'react';
import { MeshLambertMaterial, type Vector3 } from 'three';
import { withAtmosphere, type Atmosphere } from './atmosphere.ts';
import { WATER_LEVEL } from './scale.ts';

const EXTENT = 3000;

/** Still-ish water around the island. It mirrors the sky, the quay and a soft suggestion of the city instead of rendering the scene twice. */
export function Water({ atmosphere, half, skyline }: { atmosphere: Atmosphere; half: Vector3; skyline: number }) {
  const material = useMemo(() => createWaterMaterial(atmosphere, half, skyline), [atmosphere, half, skyline]);
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={WATER_LEVEL} material={material} receiveShadow raycast={() => null}>
      <planeGeometry args={[EXTENT, EXTENT]} />
    </mesh>
  );
}

function createWaterMaterial(atmosphere: Atmosphere, half: Vector3, skyline: number): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ fog: false });
  material.onBeforeCompile = (shader) => {
    withAtmosphere(shader, atmosphere);
    Object.assign(shader.uniforms, { uHalf: { value: half }, uSkyline: { value: skyline }, uWater: { value: atmosphere.light.water } });
    shader.fragmentShader = shader.fragmentShader
      // After the shared sky code, which these functions use.
      .replace('void main() {', `uniform vec3 uHalf;
        uniform float uSkyline;
        uniform vec3 uWater;
        const vec2 WIND = vec2(0.85, -0.53);
        float edgeDistance(vec2 at) {
          vec2 beyond = abs(at) - uHalf.xy;
          float box = length(max(beyond, 0.0)) + min(max(beyond.x, beyond.y), 0.0);
          return max(box, (beyond.x + beyond.y + uHalf.z) * 0.7071);
        }
        vec2 slopeAt(vec2 at, float calm) {
          vec2 drift = vec2(uClock * 0.22, uClock * 0.15);
          vec2 slope = vec2(0.0);
          slope += vec2(smoothNoise(at * 0.5 + drift) - smoothNoise(at * 0.5 + drift + vec2(0.35, 0.0)), smoothNoise(at * 0.5 + drift) - smoothNoise(at * 0.5 + drift + vec2(0.0, 0.35)));
          slope += vec2(smoothNoise(at * 1.4 - drift * 1.6) - smoothNoise(at * 1.4 - drift * 1.6 + vec2(0.35, 0.0)), smoothNoise(at * 1.4 - drift * 1.6) - smoothNoise(at * 1.4 - drift * 1.6 + vec2(0.0, 0.35))) * 0.6;
          return slope * calm;
        }
        void main() {`)
      .replace('#include <color_fragment>', `
        float distanceAway = length(vWorld - cameraPosition);
        // Relative to how far out the camera is, so a phone's wide view gets the same sea as a close one.
        float reach = length(cameraPosition);
        float calm = 1.0 - smoothstep(reach * 0.7, reach * 1.7, distanceAway) * 0.93;
        vec2 slope = slopeAt(vWorld.xz * clamp(260.0 / reach, 0.35, 1.3), calm);
        vec3 surface = normalize(vec3(slope.x * 0.5, 1.0, slope.y * 0.5));
        vec3 view = normalize(vWorld - cameraPosition);
        vec3 mirrored = reflect(view, surface);
        mirrored.y = abs(mirrored.y);
        float fresnel = 0.16 + 0.84 * pow(1.0 - max(dot(-view, surface), 0.0), 3.0);
        vec3 reflection = skyAt(mirrored);

        // Follow the mirrored ray to the island: the quay wall first, then a fading silhouette of the city.
        vec2 wobble = slope * 3.0;
        float wallShare = 0.0;
        float cityShare = 0.0;
        for (int i = 0; i < 12; i += 1) {
          float share = (float(i) + 0.5) / 12.0;
          float climb = share * (uSkyline + 3.0);
          vec2 at = vWorld.xz + wobble + mirrored.xz * (climb / max(mirrored.y, 0.25));
          float inside = 1.0 - smoothstep(-2.5, 1.0, edgeDistance(at));
          if (climb < 3.5) wallShare = max(wallShare, inside);
          else cityShare = max(cityShare, inside * (1.0 - share));
        }
        vec3 wall = mix(uHorizon, uZenith, 0.6) * 0.45;
        vec3 city = mix(uHorizon, uSunColor, 0.3) * 0.6 * (1.0 - uLamps * 0.6) + vec3(0.42, 0.26, 0.1) * uLamps;
        reflection = mix(reflection, city, cityShare * 0.55);
        reflection = mix(reflection, wall, wallShare * 0.7);

        float shore = edgeDistance(vWorld.xz);
        diffuseColor.rgb = uWater * (1.0 + 0.5 * exp(-max(shore, 0.0) * 0.16));
        float foam = (1.0 - smoothstep(0.1, 0.5, abs(shore - 0.25 - slope.x * 1.5))) * 0.3;
        // One soft path of light under the sun or the moon, broken into long streaks that melt together further out.
        vec2 sunward = normalize(uSunDirection.xz);
        float along = dot(vWorld.xz, sunward);
        float aside = dot(vWorld.xz, vec2(-sunward.y, sunward.x));
        float path = exp(-pow(aside / (20.0 + max(along, 0.0) * 0.3), 2.0)) * smoothstep(40.0, 85.0, along) * exp(-max(along - 85.0, 0.0) / 150.0);
        vec2 streak = vec2(dot(vWorld.xz, WIND) * 0.16, dot(vWorld.xz, vec2(-WIND.y, WIND.x)) * 0.95);
        float streaks = smoothNoise(streak + vec2(uClock * 0.1, slope.x * 2.0)) * 0.6 + smoothNoise(streak * 2.1 - vec2(uClock * 0.14, 3.0)) * 0.4;
        float detail = 1.0 - smoothstep(0.12, 0.5, fwidth(streak.y));
        float sparkle = path * uSunStrength * (0.04 + 0.17 * mix(0.3, smoothstep(0.42, 0.86, streaks), detail));
        vec3 waterLight = reflection * fresnel + uSunColor * sparkle + foam * uHorizon * 0.5;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += waterLight;`)
      .replace('diffuseColor.rgb *= uTint;', '')
      .replace('#include <opaque_fragment>', `outgoingLight = mix(outgoingLight, skyAt(vec3(view.x, 0.0, view.z)), smoothstep(reach * 1.3, reach * 5.0, distanceAway));
        #include <opaque_fragment>`);
  };
  return material;
}
