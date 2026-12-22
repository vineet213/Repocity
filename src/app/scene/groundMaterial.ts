import { Vector3, MeshLambertMaterial } from 'three';
import { withAtmosphere, type Atmosphere } from './atmosphere.ts';

/** Slabs are paved and get a kerb along their edges. */
export function createSlabMaterial(atmosphere: Atmosphere): MeshLambertMaterial {
  const material = new MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    withAtmosphere(shader, atmosphere);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSpot;
        varying vec3 vSize;
        varying float vUp;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vSpot = position * vSize;
        vUp = normal.y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSpot;
        varying vec3 vSize;
        varying float vUp;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vUp > 0.9) {
          vec2 inset = vSize.xz * 0.5 - abs(vSpot.xz);
          float edge = min(inset.x, inset.y);
          float soft = max(fwidth(edge), 0.001);
          float legible = 1.0 - smoothstep(0.12, 0.35, soft);
          float kerb = 1.0 - smoothstep(0.16 - soft, 0.16 + soft, edge);
          float gutter = smoothstep(0.16 - soft, 0.16 + soft, edge) - smoothstep(0.28 - soft, 0.28 + soft, edge);
          diffuseColor.rgb *= 1.0 + legible * (kerb * 0.16 - gutter * 0.16);
          diffuseColor.rgb *= 0.95 + 0.1 * smoothNoise(vWorld.xz * 0.35);
        }`);
  };
  return material;
}

/** The island: streets inside, a stone quay around the edge. `half` is half its width, half its depth and its corner cut. */
export function createIslandMaterial(atmosphere: Atmosphere, half: Vector3): MeshLambertMaterial {
  const material = new MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    withAtmosphere(shader, atmosphere);
    shader.uniforms.uHalf = { value: half };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying float vUp;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vUp = normal.y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uHalf;
        varying float vUp;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 fromEdge = uHalf.xy - abs(vWorld.xz);
        float edge = min(min(fromEdge.x, fromEdge.y), (fromEdge.x + fromEdge.y - uHalf.z) * 0.7071);
        if (vUp > 0.7) {
          float soft = max(fwidth(edge), 0.001);
          float quay = 1.0 - smoothstep(4.6 - soft, 4.6 + soft, edge);
          float coping = 1.0 - smoothstep(0.9 - soft, 0.9 + soft, edge);
          float joint = bar1(edge, 0.9, soft) + bar1(edge, 4.6, soft);
          diffuseColor.rgb *= 1.0 + quay * 0.26 + coping * 0.16 - joint * 0.22;
          vec2 flag = vWorld.xz / 1.6;
          vec2 flagSoft = fwidth(flag);
          vec2 line = 1.0 - smoothstep(vec2(0.02), 0.03 + flagSoft * 1.5, abs(fract(flag) - 0.5));
          diffuseColor.rgb *= 1.0 - max(line.x, line.y) * quay * 0.12 * (1.0 - smoothstep(0.2, 0.5, max(flagSoft.x, flagSoft.y)));
          diffuseColor.rgb *= 0.94 + 0.12 * smoothNoise(vWorld.xz * 0.22);
        } else {
          float course = vWorld.y / 0.55;
          diffuseColor.rgb *= 1.12 - (1.0 - smoothstep(0.04, 0.08 + fwidth(course), abs(fract(course) - 0.5))) * 0.22;
          // Wet, darker stone at the waterline.
          diffuseColor.rgb *= mix(0.5, 1.0, smoothstep(-3.0, -1.7, vWorld.y));
        }`)
      .replace('void main() {', `float bar1(float at, float centre, float soft) {
          return 1.0 - smoothstep(0.05, 0.08 + soft * 1.4, abs(at - centre));
        }
        void main() {`);
  };
  return material;
}
