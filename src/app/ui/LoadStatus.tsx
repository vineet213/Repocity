import { useEffect, useRef, useState } from 'react';
import type { ParsedInput } from '../../core/parseInput.ts';
import { showInvisible } from '../../core/pr/invisible.ts';
import { RepoCityError, type LoadProgress, type LoadStage } from '../../core/types.ts';
import { describeError } from '../lib/errorCopy.ts';
import { formatCount, plural } from '../lib/format.ts';
import { cancelLoad, load as startLoad } from '../state/loader.ts';
import { useApp, type LoadRequest } from '../state/store.ts';
import { BundledCities } from './NamePlate.tsx';
import { useReturnFocus } from './useReturnFocus.ts';

const STAGES: readonly { stage: LoadStage; label: string }[] = [
  { stage: 'repository', label: 'Repository' },
  { stage: 'tree', label: 'List of files' },
  { stage: 'history', label: 'Recent commits' },
  { stage: 'sources', label: 'Source files' },
  { stage: 'graph', label: 'Imports between files' },
];

const SLOW_AFTER_MS = 10_000;

const nameOf = (target: ParsedInput): string =>
  `${target.ref.owner}/${target.ref.name}${target.kind === 'pull' ? `, pull request ${target.number}` : ''}`;

export function LoadStatus() {
  const load = useApp((state) => state.load);
  switch (load.status) {
    case 'loading': return <Loading key={nameOf(load.request.target)} target={load.request.target} progress={load.progress} />;
    case 'failed': return <Failed {...load} />;
    case 'missing-file': return <MissingFile path={load.path} />;
    case 'idle': return null;
  }
}

/** Always in the page, because screen readers ignore a live region that arrives together with its text. */
export function LoadAnnouncement() {
  const text = useApp(({ load, city, pull }) => {
    if (load.status === 'loading') {
      const stage = STAGES.find((entry) => entry.stage === load.progress?.stage);
      return `Loading ${nameOf(load.request.target)}${stage ? `: ${stage.label}` : ''}`;
    }
    if (load.status !== 'idle' || !city) return '';
    const { meta, files } = city.snapshot;
    return `${meta.owner}/${meta.name}${pull ? ` with pull request ${pull.pr.number}` : ''} is ready, ${plural(files.length, 'file')}`;
  });
  return <p className="visually-hidden" role="status">{text}</p>;
}

function Loading({ target, progress }: { target: ParsedInput; progress: LoadProgress | null }) {
  const card = useRef<HTMLElement>(null);
  useReturnFocus(card);
  const isSlow = useIsSlow(progress);
  const current = STAGES.findIndex(({ stage }) => stage === progress?.stage);
  return (
    <section ref={card} className="status" aria-label="Loading">
      <h2>Building {nameOf(target)}</h2>
      {progress && (
        <ol className="steps">
          {STAGES.map(({ stage, label }, index) => {
            const isCurrent = index === current;
            const state = isCurrent ? 'current' : index < current ? 'done' : 'waiting';
            return (
              <li key={stage} className={`step step-${state}`}>
                <span>{label}</span>
                {isCurrent && progress.total > 1 && <span className="step-count">{formatCount(progress.done)} of {formatCount(progress.total)}</span>}
                {state === 'done' && <span className="step-count">Done</span>}
                {isCurrent && <progress max={Math.max(1, progress.total)} value={progress.done} aria-label={label} />}
              </li>
            );
          })}
        </ol>
      )}
      {isSlow && <p className="quiet">This is taking longer than usual. It may be a slow connection or a large repository.</p>}
      <button type="button" className="button" onClick={cancelLoad}>Cancel</button>
    </section>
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

function Failed({ request, error, hadToken }: { request: LoadRequest | null; error: unknown; hadToken: boolean }) {
  const card = useRef<HTMLElement>(null);
  useReturnFocus(card);
  const copy = describeError(error, hadToken);
  const canRetryOnReconnect = request !== null && error instanceof RepoCityError && error.code === 'network';

  useEffect(() => {
    if (!canRetryOnReconnect) return;
    const retry = (): void => void startLoad(request);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [canRetryOnReconnect, request]);

  return (
    <section ref={card} className="status status-failed" role="alert">
      <h2>{copy.title}</h2>
      {request && <p className="status-target">{nameOf(request.target)}</p>}
      <p>{copy.detail}</p>
      <div className="button-pair">
        {copy.canRetry && request && <button type="button" className="button button-primary" onClick={() => void startLoad(request)}>Try again</button>}
        {copy.tokenHelps && <button type="button" className="button" onClick={() => useApp.getState().openPanel('settings')}>{hadToken ? 'Change the token' : 'Add a GitHub token'}</button>}
        <button type="button" className="button" onClick={cancelLoad}>Dismiss</button>
      </div>
      {copy.bundledHelps && <BundledCities except={null} label="These cities open without GitHub" />}
    </section>
  );
}

function MissingFile({ path }: { path: string }) {
  const card = useRef<HTMLElement>(null);
  useReturnFocus(card);
  const openSearch = (): void => {
    cancelLoad();
    useApp.getState().openPanel('search');
  };
  return (
    <section ref={card} className="status" role="alert">
      <h2>This city has no such file</h2>
      <p className="status-target">{showInvisible(path)}</p>
      <p>It may have been moved, renamed or deleted since the link was made, or left out to keep the city readable.</p>
      <div className="button-pair">
        <button type="button" className="button button-primary" onClick={openSearch}>Find a file</button>
        <button type="button" className="button" onClick={cancelLoad}>Dismiss</button>
      </div>
    </section>
  );
}
