import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { BackSide, ShaderMaterial, type Mesh } from 'three';
import { SKY_GLSL, type Atmosphere } from './atmosphere.ts';

/** Always centred on the camera, so it is never reached. */
export function Sky({ atmosphere }: { atmosphere: Atmosphere }) {
  const dome = useRef<Mesh>(null);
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
  useFrame(({ camera }) => dome.current?.position.copy(camera.position));
  return (
    <mesh ref={dome} material={material} renderOrder={-1} frustumCulled={false} raycast={() => null}>
      <sphereGeometry args={[50, 24, 16]} />
    </mesh>
  );
}
