import { create } from 'zustand';

interface AmbienceState {
  /** The first arrival: the city rises while the camera comes down. */
  isOpening: boolean;
  /** Set once the device has proved too slow for constant drawing. */
  isSlow: boolean;
  isPaused: boolean;
}

export const useAmbience = create<AmbienceState>()(() => ({
  isOpening: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  isSlow: false,
  isPaused: false,
}));

export function endOpening(): void {
  if (useAmbience.getState().isOpening) useAmbience.setState({ isOpening: false });
}
