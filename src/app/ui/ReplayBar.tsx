import { useEffect, useLayoutEffect, useRef } from 'react';
import { formatCount, formatMonth, plural } from '../lib/format.ts';
import { useIsWide, useReducedMotion } from '../lib/useMediaQuery.ts';
import { closeReplay, openReplay, scrubReplay, toggleReplay, useReplay, type Timeline } from '../state/replay.ts';
import { useApp } from '../state/store.ts';
import { CloseIcon, PauseIcon, PlayIcon } from './icons.tsx';
import { useReturnFocus } from './useReturnFocus.ts';

/** Replays the order in which today's files arrived. */
export function ReplayBar({ timeline }: { timeline: Timeline }) {
  const position = useReplay((state) => state.position);
  const isPlaying = useReplay((state) => state.isPlaying);
  const reducedMotion = useReducedMotion();
  const isWide = useIsWide();
  const bar = useRef<HTMLElement>(null);
  const playButton = useRef<HTMLButtonElement>(null);

  useReturnFocus(bar);

  useEffect(() => {
    openReplay(timeline, !reducedMotion);
    playButton.current?.focus({ preventScroll: true });
    return closeReplay;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opens once per city; a later change of preference should not restart it
  }, [timeline]);

  useLayoutEffect(() => {
    useApp.setState({ insets: { right: 0, bottom: bar.current?.offsetHeight ?? 0 } });
    return () => useApp.setState({ insets: { right: 0, bottom: 0 } });
  }, [isWide]);

  const total = timeline.days.length;
  const shown = Math.min(total, Math.floor(position * total));
  const day = timeline.days[Math.max(0, shown - 1)] ?? null;
  const date = day ? formatMonth(day) : 'Date unknown';

  return (
    <section ref={bar} className="replay" aria-label="Watch it grow" data-covers-signs>
      <div className="replay-row">
        <button ref={playButton} type="button" className="icon-button" aria-label={isPlaying ? 'Pause' : 'Play'} onClick={toggleReplay}>
          {isPlaying ? <PauseIcon /> : <PlayIcon />}
        </button>
        <p className="replay-date">{date}</p>
        <p className="replay-count">{formatCount(shown)} of {plural(total, 'file')}</p>
        <button type="button" className="icon-button" aria-label="Close" onClick={() => useApp.getState().closePanel()}><CloseIcon /></button>
      </div>
      <input
        type="range"
        className="replay-track"
        min={0}
        max={total}
        value={shown}
        aria-label="Point in history"
        aria-valuetext={`${date}, ${shown} of ${total} files`}
        onChange={(event) => scrubReplay(Number(event.target.value) / total)}
      />
      <p className="quiet">
        Today’s files in the order they were first added. Deleted files are not shown.
        {timeline.undated > 0 && ` ${plural(timeline.undated, 'file')} without a known date come last.`}
      </p>
    </section>
  );
}
