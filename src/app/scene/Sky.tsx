import { useEffect, useMemo } from 'react';
import { BackSide, ShaderMaterial, type Camera, type Mesh, type Scene, type WebGLRenderer } from 'three';
import { SKY_GLSL, type Atmosphere } from './atmosphere.ts';

/** Keeps the dome around whichever camera is drawing, so it is never reached. */
function followCamera(this: Mesh, _gl: WebGLRenderer, _scene: Scene, camera: Camera): void {
  this.position.setFromMatrixPosition(camera.matrixWorld);
  this.updateMatrixWorld();
}

export function Sky({ atmosphere }: { atmosphere: Atmosphere }) {
  const material = useMemo(() => new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: atmosphere.uniforms,
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      ${SKY_GLSL}
      varying vec3 vDirection;
      void main() {
        gl_FragColor = vec4(skyAt(normalize(vDirection)), 1.0);
        #include <colorspace_fragment>
      }`,
  }), [atmosphere]);
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh onBeforeRender={followCamera} material={material} renderOrder={-1} frustumCulled={false} raycast={() => null}>
      <sphereGeometry args={[50, 24, 16]} />
    </mesh>
  );
}
