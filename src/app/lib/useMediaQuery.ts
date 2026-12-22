import { useCallback, useSyncExternalStore } from 'react';

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

export const useReducedMotion = (): boolean => useMediaQuery('(prefers-reduced-motion: reduce)');
/** Must match the breakpoint in the stylesheets. */
const WIDE = '(min-width: 900px)';
export const useIsWide = (): boolean => useMediaQuery(WIDE);
export const isWideScreen = (): boolean => window.matchMedia(WIDE).matches;
