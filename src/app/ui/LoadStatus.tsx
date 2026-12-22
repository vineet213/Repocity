import { useEffect, useRef } from 'react';
import type { ParsedInput } from '../../core/parseInput.ts';
import { showInvisible } from '../../core/pr/invisible.ts';
import { RepoCityError } from '../../core/types.ts';
import { describeError } from '../lib/errorCopy.ts';
import { plural } from '../lib/format.ts';
import { cancelLoad, load as startLoad } from '../state/loader.ts';
import { useApp, type LoadRequest } from '../state/store.ts';
import { STAGES } from './LoadingScreen.tsx';
import { BundledCities } from './NamePlate.tsx';
import { useReturnFocus } from './useReturnFocus.ts';

const nameOf = (target: ParsedInput): string =>
  `${target.ref.owner}/${target.ref.name}${target.kind === 'pull' ? `, pull request ${target.number}` : ''}`;

export function LoadStatus() {
  const load = useApp((state) => state.load);
  switch (load.status) {
    case 'failed': return <Failed {...load} />;
    case 'missing-file': return <MissingFile path={load.path} />;
    case 'loading':
    case 'idle': return null;
  }
}

/** Always in the page, because screen readers ignore a live region that arrives together with its text. */
export function LoadAnnouncement() {
  const text = useApp(({ load, city, pull }) => {
    if (load.status === 'loading') {
      const stage = load.progress && STAGES[load.progress.stage];
      return `Loading ${nameOf(load.request.target)}${stage ? `: ${stage.label}` : ''}`;
    }
    if (load.status !== 'idle' || !city) return '';
    const { meta, files } = city.snapshot;
    return `${meta.owner}/${meta.name}${pull ? ` with pull request ${pull.pr.number}` : ''} is ready, ${plural(files.length, 'file')}`;
  });
  return <p className="visually-hidden" role="status">{text}</p>;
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
