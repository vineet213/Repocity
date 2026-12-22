import { useEffect, useRef, useState } from 'react';
import type { LoadProgress, LoadStage } from '../../core/types.ts';
import { formatCount } from '../lib/format.ts';
import { cancelLoad } from '../state/loader.ts';
import { useApp, type LoadRequest } from '../state/store.ts';
import { useReturnFocus } from './useReturnFocus.ts';

/** What each stage is called, and how much of the whole is behind it once it ends. */
export const STAGES: Record<LoadStage, { label: string; from: number; to: number }> = {
  repository: { label: 'Finding the repository', from: 0, to: 0.08 },
  tree: { label: 'Listing its files', from: 0.08, to: 0.2 },
  history: { label: 'Reading recent commits', from: 0.2, to: 0.4 },
  sources: { label: 'Reading source files', from: 0.4, to: 0.95 },
  graph: { label: 'Connecting imports', from: 0.95, to: 1 },
};
const SLOW_AFTER_MS = 10_000;
/** Must outlast the fade in styles/base.css. */
const LEAVE_MS = 800;
/** Heights of the skyline that fills up, out of 100. */
const SKYLINE = [34, 52, 40, 72, 58, 96, 66, 84, 46, 60, 38, 50];
const BAR = 14;
const GAP = 4;

interface Shown { request: LoadRequest; progress: LoadProgress | null }

/** Covers the change from one city to the next, and stays a moment while it fades. */
export function LoadingScreen() {
  const load = useApp((state) => state.load);
  const isLoading = load.status === 'loading';
  const [shown, setShown] = useState<Shown | null>(null);
  if (isLoading && (shown?.request !== load.request || shown.progress !== load.progress)) setShown(load);

  useEffect(() => {
    if (isLoading) return;
    const timer = window.setTimeout(() => setShown(null), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [isLoading]);

  return shown && <Screen shown={shown} isLeaving={!isLoading} isReady={load.status === 'idle'} />;
}

function Screen({ shown: { request, progress }, isLeaving, isReady }: { shown: Shown; isLeaving: boolean; isReady: boolean }) {
  const screen = useRef<HTMLElement>(null);
  useReturnFocus(screen, isLeaving);
  const isSlow = useIsSlow(progress);
  const { target } = request;
  const stage = progress && STAGES[progress.stage];
  const done = isLeaving && isReady ? 1 : stage && progress ? stage.from + (stage.to - stage.from) * (progress.done / Math.max(1, progress.total)) : 0;
  return (
    <section ref={screen} className={`loading-screen ${isLeaving ? 'loading-screen-leaving' : ''}`} aria-label="Loading" inert={isLeaving}>
      <div className="loading-content">
        <Skyline done={done} />
        <h2 className="name-plate"><span className="name-owner">{target.ref.owner}/</span>{target.ref.name}</h2>
        {target.kind === 'pull' && <p>Pull request {target.number}</p>}
        <p className="loading-step">
          {stage?.label ?? 'Opening the city'}
          {progress && progress.total > 1 && <span className="quiet"> {formatCount(progress.done)} of {formatCount(progress.total)}</span>}
        </p>
        {isSlow && <p className="quiet">This is taking longer than usual. It may be a slow connection or a large repository.</p>}
        <button type="button" className="button" onClick={cancelLoad}>Cancel</button>
      </div>
    </section>
  );
}

/** A progress bar in the shape of a city: buildings rise from left to right. */
function Skyline({ done }: { done: number }) {
  return (
    <svg className="skyline" viewBox={`0 0 ${SKYLINE.length * (BAR + GAP) - GAP} 102`} role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(done * 100)}>
      {SKYLINE.map((height, index) => (
        <g key={index} className={done >= index / SKYLINE.length ? 'skyline-risen' : ''}>
          <rect className="skyline-plot" x={index * (BAR + GAP)} y={98} width={BAR} height={2} />
          <rect className="skyline-building" x={index * (BAR + GAP)} y={100 - height} width={BAR} height={height} />
        </g>
      ))}
    </svg>
  );
}

/** True when progress has not moved for a while. */
function useIsSlow(progress: LoadProgress | null): boolean {
  const [slowAt, setSlowAt] = useState<LoadProgress | null | undefined>(undefined);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlowAt(progress), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [progress]);
  return slowAt === progress;
}
