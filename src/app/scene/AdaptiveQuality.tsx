import { useFrame, useThree } from '@react-three/fiber';
import { useRef } from 'react';
import { useAmbience } from '../state/ambience.ts';

/** Pixel ratio, and whether water and clouds move. Slower devices go down the list. */
const LEVELS = [
  { pixelRatio: 2, isSlow: false },
  { pixelRatio: 1.5, isSlow: false },
  { pixelRatio: 1, isSlow: false },
  { pixelRatio: 1, isSlow: true },
] as const;
const SAMPLE_FRAMES = 24;
const SLOW_FRAME_SECONDS = 1 / 32;
const FAST_FRAME_SECONDS = 1 / 50;
/** Fast samples in a row before trying the level above. Doubles after every step down, so the picture does not flicker between two. */
const FIRST_PATIENCE = 6;

export function AdaptiveQuality() {
  const setDpr = useThree((state) => state.setDpr);
  const internal = useThree((state) => state.internal);
  const sample = useRef({ frames: 0, seconds: 0, isRunning: false });
  const quality = useRef({ level: 0, fastSamples: 0, patience: FIRST_PATIENCE });

  const moveTo = (level: number): void => {
    const next = LEVELS[level];
    if (!next) return;
    quality.current.level = level;
    quality.current.fastSamples = 0;
    setDpr(Math.min(window.devicePixelRatio, next.pixelRatio));
    useAmbience.setState({ isSlow: next.isSlow });
  };

  useFrame((_, delta) => {
    // Time since the last frame only says something about speed when that frame had asked for this one.
    const isMeasured = sample.current.isRunning;
    sample.current.isRunning = internal.frames > 1;
    if (!isMeasured) return;
    sample.current.frames += 1;
    sample.current.seconds += delta;
    if (sample.current.frames < SAMPLE_FRAMES) return;
    const average = sample.current.seconds / sample.current.frames;
    sample.current.frames = 0;
    sample.current.seconds = 0;

    const { level, fastSamples, patience } = quality.current;
    if (average > SLOW_FRAME_SECONDS) {
      quality.current.patience = patience * 2;
      moveTo(level + 1);
    } else if (average < FAST_FRAME_SECONDS && fastSamples + 1 >= patience) {
      moveTo(level - 1);
    } else {
      quality.current.fastSamples = average < FAST_FRAME_SECONDS ? fastSamples + 1 : 0;
    }
  });
  return null;
}
