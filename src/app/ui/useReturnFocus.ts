import { useLayoutEffect, type RefObject } from 'react';

const isUsable = (element: Element | null): element is HTMLElement =>
  element instanceof HTMLElement && element !== document.body && element.isConnected && element.offsetParent !== null;

/** When something that held the focus goes away, or starts to fade, gives it back to whatever had it before, or else to the map. */
export function useReturnFocus(container: RefObject<HTMLElement | null>, isLeaving = false): void {
  useLayoutEffect(() => {
    const element = container.current;
    const opener = document.activeElement;
    return () => {
      if (!element?.contains(document.activeElement)) return;
      // By the next frame, anything opened in its place has taken the focus.
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body && !element.contains(document.activeElement)) return;
        const target = isUsable(opener) ? opener : document.querySelector<HTMLElement>('.stage');
        target?.focus({ preventScroll: true });
      });
    };
  }, [container, isLeaving]);
}
