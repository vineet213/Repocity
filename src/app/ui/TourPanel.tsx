import { showInvisible } from '../../core/pr/invisible.ts';
import { plural } from '../lib/format.ts';
import { introductionTo } from '../lib/introduction.ts';
import { useApp } from '../state/store.ts';
import { FileList } from './FileList.tsx';
import { Panel } from './Panel.tsx';

export function TourPanel() {
  const tour = useApp((state) => state.tour);
  const city = useApp((state) => state.city);
  const pull = useApp((state) => state.pull);
  const stop = tour?.stops[tour.index];
  if (!tour || !stop) return null;
  const { goToStop, closePanel } = useApp.getState();
  const isLast = tour.index === tour.stops.length - 1;
  return (
    <Panel
      title={stop.title}
      subject={stop.id}
      steady
      footer={
        <>
          <span className="quiet" aria-live="polite">Stop {tour.index + 1} of {tour.stops.length}<span className="visually-hidden">: {stop.title}</span></span>
          <span className="button-pair">
            {tour.stops.length > 1 && <button type="button" className="button" disabled={tour.index === 0} onClick={() => goToStop(tour.index - 1)}>Previous</button>}
            <button type="button" className="button button-primary tour-next" onClick={() => (isLast ? closePanel() : goToStop(tour.index + 1))}>
              {isLast ? 'Finish' : 'Next'}
            </button>
          </span>
        </>
      }
    >
      {/* Colours mean something else while a pull request is open. */}
      {tour.index === 0 && city && !pull && <p>{introductionTo(city)}</p>}
      <p>{showInvisible(stop.body)}</p>
      {stop.focus.length > 0 && (
        <section className="block">
          <h3>{plural(stop.focus.length, 'building')} highlighted</h3>
          <FileList key={stop.id} paths={stop.focus} label="Buildings highlighted at this stop" />
        </section>
      )}
    </Panel>
  );
}
