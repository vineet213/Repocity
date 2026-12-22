import { introductionTo } from '../lib/introduction.ts';
import type { CityModel } from '../state/cityModel.ts';
import { useApp } from '../state/store.ts';
import { CloseIcon } from './icons.tsx';

const hasMouse = window.matchMedia('(pointer: fine)').matches;

/** Shown until someone opens anything, or closes it. */
export function Introduction({ city }: { city: CityModel }) {
  return (
    <div className="introduction" data-covers-signs>
      <p>{introductionTo(city)} {hasMouse ? 'Click' : 'Tap'} one, or open your own repository.</p>
      <button type="button" className="icon-button" aria-label="Close introduction" onClick={() => useApp.setState({ isIntroduced: true })}><CloseIcon /></button>
    </div>
  );
}
