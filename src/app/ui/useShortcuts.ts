import { useEffect } from 'react';
import { useApp } from '../state/store.ts';

const isTyping = (target: EventTarget | null): boolean => target instanceof HTMLInputElement;

/** Escape closes, slash searches, and left and right walk the tour. */
export function useShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const { panel, tour, city, closePanel, openPanel, goToStop } = useApp.getState();
      if (event.key === 'Escape' && panel) closePanel();
      else if (isTyping(event.target)) return;
      else if (event.key === '/' && city) openPanel('search');
      else if (tour && event.key === 'ArrowRight') goToStop(tour.index + 1);
      else if (tour && event.key === 'ArrowLeft') goToStop(tour.index - 1);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
