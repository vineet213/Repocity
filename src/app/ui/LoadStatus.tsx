import { useEffect, useState } from 'react';
import type { ParsedInput } from '../../core/parseInput.ts';
import { RepoCityError, type LoadProgress, type LoadStage } from '../../core/types.ts';
import { describeError } from '../lib/errorCopy.ts';
import { formatCount } from '../lib/format.ts';
import { cancelLoad, openTarget } from '../state/loader.ts';
import { useApp } from '../state/store.ts';
import { BundledCities } from './NamePlate.tsx';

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
  if (load.status === 'loading') return <Loading key={nameOf(load.target)} target={load.target} progress={load.progress} />;
  if (load.status === 'failed') return <Failed target={load.target} error={load.error} />;
  return null;
}

function Loading({ target, progress }: { target: ParsedInput; progress: LoadProgress | null }) {
  const isSlow = useIsSlow(progress);
  const current = STAGES.findIndex(({ stage }) => stage === progress?.stage);
  const isFromGitHub = progress !== null;
  return (
    <section className="status" aria-label="Loading">
      <h2>Building {nameOf(target)}</h2>
      {isFromGitHub && (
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
      <p className="visually-hidden" role="status">
        Loading {nameOf(target)}{current >= 0 ? `: ${STAGES[current]?.label ?? ''}` : ''}
      </p>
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

function Failed({ target, error }: { target: ParsedInput | null; error: unknown }) {
  const hasToken = useApp((state) => state.githubToken !== '');
  const copy = describeError(error, hasToken);
  const canRetryOnReconnect = target !== null && error instanceof RepoCityError && error.code === 'network';

  useEffect(() => {
    if (!canRetryOnReconnect) return;
    const retry = (): void => void openTarget(target);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [canRetryOnReconnect, target]);

  return (
    <section className="status status-failed" role="alert">
      <h2>{copy.title}</h2>
      {target && <p className="status-target">{nameOf(target)}</p>}
      <p>{copy.detail}</p>
      <div className="button-pair">
        {copy.canRetry && target && <button type="button" className="button button-primary" onClick={() => void openTarget(target)}>Try again</button>}
        {copy.tokenHelps && <button type="button" className="button" onClick={() => useApp.getState().openPanel('settings')}>{hasToken ? 'Change the token' : 'Add a GitHub token'}</button>}
        <button type="button" className="button" onClick={() => useApp.setState({ load: { status: 'idle' } })}>Dismiss</button>
      </div>
      {copy.bundledHelps && <BundledCities except={null} label="These cities open without GitHub" />}
    </section>
  );
}
