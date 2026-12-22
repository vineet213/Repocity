import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { useReducedMotion } from '../lib/useMediaQuery.ts';
import { useAmbience } from '../state/ambience.ts';
import type { Atmosphere } from './atmosphere.ts';

/** Without input for this long, everything comes to rest and the scene stops drawing. */
const REST_AFTER_MS = 45_000;
const INPUTS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

/** Moves the water and the clouds. It draws only while someone is looking, on devices that can afford it. */
export function AmbientClock({ atmosphere }: { atmosphere: Atmosphere }) {
  const invalidate = useThree((state) => state.invalidate);
  const isStill = useReducedMotion();
  const isSlow = useAmbience((state) => state.isSlow);
  const isPaused = useAmbience((state) => state.isPaused);
  const mayMove = !isStill && !isSlow && !isPaused;
  const lastInput = useRef(0);

  useEffect(() => {
    if (!mayMove) return;
    const wake = (): void => {
      lastInput.current = performance.now();
      if (!document.hidden) invalidate();
    };
    wake();
    for (const input of INPUTS) window.addEventListener(input, wake, { passive: true });
    document.addEventListener('visibilitychange', wake);
    return () => {
      for (const input of INPUTS) window.removeEventListener(input, wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [mayMove, invalidate]);

  useFrame((_, delta) => {
    if (!mayMove || document.hidden || performance.now() - lastInput.current > REST_AFTER_MS) return;
    atmosphere.uniforms.uClock.value += Math.min(delta, 0.1);
    invalidate();
  });
  return null;
}
