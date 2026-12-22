import { create } from 'zustand';

export interface PictureSize { width: number; height: number }

/** Set by the 3D scene while it can draw. Returns the current view without any interface. */
export const usePicture = create<{ take: ((size: PictureSize) => HTMLCanvasElement) | null }>()(() => ({ take: null }));
