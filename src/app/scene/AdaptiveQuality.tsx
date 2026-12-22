import { useFrame, useThree } from '@react-three/fiber';
import { useRef } from 'react';
import { useAmbience } from '../state/ambience.ts';

const MAX_PIXEL_RATIO = 2;
const STEPS = [MAX_PIXEL_RATIO, 1.5, 1];
const SLOW_FRAME_SECONDS = 1 / 32;
const SAMPLE_FRAMES = 24;
/** A longer gap means the scene was idle, not slow. */
const IDLE_SECONDS = 0.4;

/** Draws fewer pixels on devices that cannot keep up, then stops the moving water and clouds. It never steps back up, so the picture does not flicker between two sharpnesses. */
export function AdaptiveQuality() {
  const setDpr = useThree((state) => state.setDpr);
  const sample = useRef({ frames: 0, seconds: 0 });
  useFrame(({ viewport }, delta) => {
    if (delta > IDLE_SECONDS) {
      sample.current = { frames: 0, seconds: 0 };
      return;
    }
    sample.current.frames += 1;
    sample.current.seconds += delta;
    if (sample.current.frames < SAMPLE_FRAMES) return;
    const isSlow = sample.current.seconds / SAMPLE_FRAMES > SLOW_FRAME_SECONDS;
    sample.current = { frames: 0, seconds: 0 };
    const next = STEPS.find((step) => step < viewport.dpr);
    if (!isSlow) return;
    if (next !== undefined) setDpr(next);
    else useAmbience.setState({ isSlow: true });
  });
  return null;
}
