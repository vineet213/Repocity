import { GOLDEN_HOUR, nameOfTime, NIGHT, scrubTo, sweepTo, useTime } from '../state/timeOfDay.ts';
import { MoonIcon, SunIcon } from './icons.tsx';

/** Drag for any hour, or jump to one of the two stops. */
export function TimeDial() {
  const time = useTime((state) => state.time);
  const name = nameOfTime(time);
  return (
    <div className="dial" role="group" aria-label="Time of day">
      <button type="button" className="icon-button" aria-label="Day" aria-pressed={time === GOLDEN_HOUR} onClick={() => sweepTo(GOLDEN_HOUR)}><SunIcon /></button>
      <input
        type="range"
        className="dial-track"
        min={0}
        max={100}
        value={Math.round(time * 100)}
        aria-label="Hour"
        aria-valuetext={name}
        title={name}
        onChange={(event) => scrubTo(Number(event.target.value) / 100)}
      />
      <button type="button" className="icon-button" aria-label="Night" aria-pressed={time === NIGHT} onClick={() => sweepTo(NIGHT)}><MoonIcon /></button>
    </div>
  );
}
