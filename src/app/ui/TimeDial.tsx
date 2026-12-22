import { MORNING, nameOfTime, NIGHT, scrubTo, sweepTo, useTime } from '../state/timeOfDay.ts';
import { MinusIcon, MoonIcon, PlusIcon, SunIcon } from './icons.tsx';

/** Ten steps from one end to the other. */
const STEP = 0.1;

const stepFrom = (time: number, step: number): number => Math.min(NIGHT, Math.max(MORNING, Math.round((time + step) * 100) / 100));

/** Drag for any hour, go step by step, or jump to either end. */
export function TimeDial() {
  const time = useTime((state) => state.time);
  const name = nameOfTime(time);
  return (
    <div className="dial" role="group" aria-label="Time of day">
      <button type="button" className="icon-button" aria-label="Day" title="Day" aria-pressed={time === MORNING} onClick={() => sweepTo(MORNING)}><SunIcon /></button>
      <button type="button" className="icon-button" aria-label="Earlier" title="Earlier" disabled={time <= MORNING} onClick={() => scrubTo(stepFrom(time, -STEP))}><MinusIcon /></button>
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
      <button type="button" className="icon-button" aria-label="Later" title="Later" disabled={time >= NIGHT} onClick={() => scrubTo(stepFrom(time, STEP))}><PlusIcon /></button>
      <button type="button" className="icon-button" aria-label="Night" title="Night" aria-pressed={time === NIGHT} onClick={() => sweepTo(NIGHT)}><MoonIcon /></button>
    </div>
  );
}
