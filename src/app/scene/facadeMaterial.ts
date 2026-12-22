import { MeshLambertMaterial } from 'three';
import { withAtmosphere, type Atmosphere } from './atmosphere.ts';

/** How a wall is drawn. The number is passed to the shader. */
export const FACADE = { blank: 0, punched: 1, tall: 2, arched: 3 } as const;
export type Facade = keyof typeof FACADE;

/**
 * Stone, brick and copper with windows, cornices and footings, all drawn in the shader so that a building costs a few boxes.
 * Per instance: `traits` (seed, facade, base height above the slab) and `lights` (glow, share of windows lit).
 */
export function createFacadeMaterial(atmosphere: Atmosphere): MeshLambertMaterial {
  const material = new MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    withAtmosphere(shader, atmosphere);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 traits;
        attribute vec2 lights;
        varying vec3 vTraits;
        varying vec2 vLights;
        varying vec3 vSpot;
        varying vec3 vSize;
        varying vec3 vFacing;
        varying vec3 vWorldFacing;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vTraits = traits;
        vLights = lights;
        vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vSpot = position * vSize;
        vFacing = normal;
        vWorldFacing = normalize(mat3(instanceMatrix) * (normal / vec3(dot(instanceMatrix[0], instanceMatrix[0]), dot(instanceMatrix[1], instanceMatrix[1]), dot(instanceMatrix[2], instanceMatrix[2]))));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uLampColor;
        uniform vec3 uGlass;
        varying vec3 vTraits;
        varying vec2 vLights;
        varying vec3 vSpot;
        varying vec3 vSize;
        varying vec3 vFacing;
        varying vec3 vWorldFacing;
        float randomAt(vec2 cell, float seed) {
          return fract(sin(dot(cell, vec2(12.9898, 78.233)) + seed * 417.31) * 43758.5453);
        }
        float bar(float at, float from, float to, float soft) {
          return smoothstep(from - soft, from + soft, at) - smoothstep(to - soft, to + soft, at);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 windowLight = vec3(0.0);
        bool isWall = abs(vFacing.y) < 0.1;
        float facade = vTraits.y;
        if (!isWall && vFacing.y > 0.99) {
          // Flat roof: pale parapet, gravel inside. Gone once it would be thinner than a pixel.
          vec2 inset = vSize.xz * 0.5 - abs(vSpot.xz);
          float edge = min(inset.x, inset.y);
          float soft = fwidth(edge);
          float legible = (1.0 - smoothstep(0.1, 0.3, soft)) * step(1.2, min(vSize.x, vSize.z)) * step(0.5, facade);
          diffuseColor.rgb *= 1.0 - legible * (smoothstep(0.24 - soft, 0.24 + soft, edge) * 0.12 + bar(edge, 0.22, 0.44, soft) * 0.22);
        } else if (!isWall) {
          // Standing seams on pitched and vaulted roofs.
          float seam = vSpot.x / 0.8;
          float soft = fwidth(seam);
          diffuseColor.rgb *= 1.0 - (1.0 - smoothstep(0.08, 0.08 + soft * 1.5, abs(fract(seam) - 0.5))) * (1.0 - smoothstep(0.25, 0.6, soft)) * 0.22;
        } else {
          float aboveSlab = vTraits.z + vSpot.y;
          diffuseColor.rgb *= 1.0 - 0.34 * exp(-aboveSlab * 1.1);
          bool alongZ = abs(vFacing.x) > 0.5;
          float span = alongZ ? vSize.z : vSize.x;
          float across = (alongZ ? vSpot.z : vSpot.x) + span * 0.5;

          // Courses of stone or brick, only close up.
          float course = aboveSlab / 0.22;
          float courseSoft = fwidth(course);
          diffuseColor.rgb *= 1.0 - (1.0 - smoothstep(0.0, 0.12 + courseSoft, abs(fract(course) - 0.5))) * (1.0 - smoothstep(0.15, 0.4, courseSoft)) * 0.09;

          if (facade > 0.5) {
            float growth = clamp(min(vSize.x, vSize.z) / 8.0, 1.0, 2.2);
            vec2 paneSize = growth * (facade < 1.5 ? vec2(0.95, 1.1) : facade < 2.5 ? vec2(0.8, 1.25) : vec2(1.15, 1.9));
            vec4 opening = facade < 1.5 ? vec4(0.26, 0.74, 0.26, 0.76) : facade < 2.5 ? vec4(0.17, 0.83, 0.12, 0.84) : vec4(0.24, 0.76, 0.12, 0.8);
            float columns = max(1.0, floor(span / paneSize.x));
            float rows = max(1.0, floor((vSize.y - 0.3) / paneSize.y));
            vec2 grid = vec2(across / span * columns, (vSpot.y - 0.2) / paneSize.y);
            vec2 soft = fwidth(grid);
            float legible = 1.0 - smoothstep(0.3, 0.75, max(soft.x, soft.y));
            float hasFloor = step(0.0, grid.y) * step(grid.y, rows) * step(0.9, vSize.y);
            vec2 at = fract(grid);
            float pane = bar(at.x, opening.x, opening.y, soft.x) * bar(at.y, opening.z, opening.w, soft.y);
            if (facade > 2.5) {
              // Round heads for the halls.
              vec2 head = vec2((at.x - 0.5) * paneSize.x, max(0.0, at.y - 0.62) * paneSize.y);
              pane *= 1.0 - smoothstep(0.26, 0.32, length(head) / growth);
            }
            float share = (opening.y - opening.x) * (opening.w - opening.z);
            float glassShare = mix(share, pane, legible) * hasFloor;

            // A lighter sill and a shaded top edge give each opening some depth.
            float reveal = bar(at.x, opening.x, opening.y, soft.x) * bar(at.y, opening.w - 0.1, opening.w, soft.y) * legible * hasFloor;
            float cornice = smoothstep(vSize.y - 0.34, vSize.y - 0.28, vSpot.y);
            diffuseColor.rgb *= 1.0 + cornice * 0.07;

            vec2 cell = floor(grid);
            float chance = randomAt(cell, vTraits.x);
            vec3 view = normalize(vWorld - cameraPosition);
            vec3 tilt = vec3(randomAt(cell, vTraits.x + 0.3) - 0.5, chance - 0.5, randomAt(cell, vTraits.x + 0.7) - 0.5) * 0.12;
            vec3 mirrored = reflect(view, normalize(vWorldFacing + tilt * legible));
            mirrored.y = abs(mirrored.y) * 0.6;
            vec3 reflection = skyAt(normalize(mirrored)) * 0.42;
            float facingSun = smoothstep(0.25, 0.8, dot(vWorldFacing, uSunDirection));
            float flash = facingSun * uGlint * mix(0.1, step(0.86, chance), legible);
            diffuseColor.rgb = mix(diffuseColor.rgb, uGlass, glassShare * 0.82);
            windowLight = (reflection * (1.0 - uLamps * 0.7) * (1.0 - reveal * 0.6) + uSunColor * flash * 0.95) * glassShare;

            // Lamps come on one window at a time as evening falls.
            float litShare = vLights.y * uLamps;
            float isLit = mix(litShare, step(randomAt(cell, vTraits.x + 0.11), litShare), legible);
            float warmth = 0.72 + 0.4 * chance;
            windowLight = mix(windowLight, uLampColor * warmth, isLit * glassShare * smoothstep(0.0, 0.5, uLamps));
          }
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * vLights.x * (1.0 + uLamps * 3.6) + windowLight;`);
  };
  return material;
}
