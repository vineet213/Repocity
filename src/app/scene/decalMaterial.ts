import { AdditiveBlending, NormalBlending, ShaderMaterial, type Color } from 'three';

const VERTEX = `
  varying vec2 vSpot;
  varying vec2 vHalf;
  void main() {
    vHalf = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[2].xyz)) * 0.5;
    vSpot = position.xz * vHalf * 2.0;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }`;

/** Darkens the slab around a building's foot. The quad must reach `margin` beyond the walls. */
export function createContactMaterial(color: Color, strength: number, margin: number): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
    uniforms: { uColor: { value: color }, uStrength: { value: strength }, uMargin: { value: margin } },
    vertexShader: VERTEX,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uStrength;
      uniform float uMargin;
      varying vec2 vSpot;
      varying vec2 vHalf;
      void main() {
        float away = length(max(abs(vSpot) - (vHalf - uMargin), 0.0)) / uMargin;
        float dark = 1.0 - smoothstep(0.0, 1.0, away);
        gl_FragColor = vec4(uColor, dark * dark * uStrength);
        #include <colorspace_fragment>
      }`,
  });
}

/** A round pool of lamplight, as strong as the street lamps are on. */
export function createPoolMaterial(color: Color, strength: number, lamps: { value: number }): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uColor: { value: color }, uStrength: { value: strength }, uLamps: lamps },
    vertexShader: VERTEX,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uStrength;
      uniform float uLamps;
      varying vec2 vSpot;
      varying vec2 vHalf;
      void main() {
        float glow = 1.0 - smoothstep(0.0, 1.0, length(vSpot) / vHalf.x);
        gl_FragColor = vec4(uColor, glow * glow * uStrength * smoothstep(0.3, 0.9, uLamps));
        #include <colorspace_fragment>
      }`,
  });
}
