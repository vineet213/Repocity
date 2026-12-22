import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Fog, type DirectionalLight, type HemisphereLight } from 'three';
import type { CityModel } from '../state/cityModel.ts';
import { useTime } from '../state/timeOfDay.ts';
import type { Atmosphere } from './atmosphere.ts';
import { setLightAt } from './lightCycle.ts';

const SUN_DISTANCE = 170;
const SHADOW_REACH = 88;
/** Haze starts a little behind the point the camera looks at. */
const HAZE = { from: 1.05, to: 3.4 };

/** Sun or moon, sky fill and haze, all following the time dial. */
export function Lighting({ city, atmosphere }: { city: CityModel; atmosphere: Atmosphere }) {
  const sun = useRef<DirectionalLight>(null);
  const fill = useRef<HemisphereLight>(null);
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);
  const shadowSize = Math.min(4096, gl.capabilities.maxTextureSize);

  const fog = useMemo(() => new Fog('white'), []);
  useEffect(() => {
    scene.fog = fog;
    return () => { scene.fog = null; };
  }, [scene, fog]);

  // Shadows are only redrawn when the city or the sun moves.
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [gl, city, invalidate]);
  useEffect(() => useTime.subscribe(() => invalidate()), [invalidate]);

  const shownTime = useRef(-1);
  useFrame(({ camera }) => {
    const { light, uniforms } = atmosphere;
    const { time } = useTime.getState();
    if (time !== shownTime.current && sun.current && fill.current) {
      shownTime.current = time;
      setLightAt(time, light);
      sun.current.position.copy(light.sunDirection).multiplyScalar(SUN_DISTANCE);
      sun.current.color.copy(light.sun);
      sun.current.intensity = light.sunStrength;
      fill.current.color.copy(light.fill);
      fill.current.groundColor.copy(light.bounce);
      fill.current.intensity = light.fillStrength;
      fog.color.copy(light.horizon).lerp(light.zenith, 0.25);
      uniforms.uSunStrength.value = light.sunStrength;
      uniforms.uLamps.value = light.lamps;
      uniforms.uGlint.value = light.glint;
      gl.shadowMap.needsUpdate = true;
    }
    const distance = camera.position.length();
    fog.near = distance * HAZE.from;
    fog.far = distance * HAZE.to;
  }, -2);

  return (
    <>
      <hemisphereLight ref={fill} />
      <directionalLight
        ref={sun}
        castShadow
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-radius={1.6}
        shadow-bias={-0.0003}
        shadow-normalBias={0.05}
        shadow-camera-left={-SHADOW_REACH}
        shadow-camera-right={SHADOW_REACH}
        shadow-camera-top={SHADOW_REACH}
        shadow-camera-bottom={-SHADOW_REACH}
        shadow-camera-near={1}
        shadow-camera-far={360}
      />
    </>
  );
}
