import type { ReactNode } from 'react';
import type { SignalLevel } from '../../core/types.ts';
import type { Form } from '../scene/buildingForm.ts';

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg className="icon" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
      {children}
    </svg>
  );
}

export const SearchIcon = () => <Icon><circle cx="8.5" cy="8.5" r="5.5" /><path d="m12.5 12.5 5 5" /></Icon>;
export const TourIcon = () => <Icon><path d="M10 18V2M10 3h6l2 2.5L16 8h-6M10 9H4l-2 2.5L4 14h6" /></Icon>;
export const KeyIcon = () => <Icon><path d="M3 5h4M3 10h4M3 15h4M10 5h7M10 10h7M10 15h7" /></Icon>;
export const SettingsIcon = () => <Icon><path d="M2 6h9M15 6h3M2 14h3M9 14h9" /><circle cx="13" cy="6" r="2" /><circle cx="7" cy="14" r="2" /></Icon>;
export const PullIcon = () => <Icon><circle cx="5" cy="4" r="2" /><circle cx="5" cy="16" r="2" /><circle cx="15" cy="16" r="2" /><path d="M5 6v8M15 14V7q0-3-3-3H9m2.5-2.5L9 4l2.5 2.5" /></Icon>;
export const CloseIcon = () => <Icon><path d="m4 4 12 12M16 4 4 16" /></Icon>;
export const PlusIcon = () => <Icon><path d="M10 3v14M3 10h14" /></Icon>;
export const MinusIcon = () => <Icon><path d="M3 10h14" /></Icon>;
export const HomeIcon = () => <Icon><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" /></Icon>;

export const CameraIcon = () => <Icon><path d="M2 6h4l1.5-2.5h5L14 6h4v10H2z" /><circle cx="10" cy="10.8" r="2.8" /></Icon>;
export const GrowIcon = () => <Icon><path d="M2 17h16M4 17v-4h3v4M8.5 17V9h3v8M13 17V3h3v14" /></Icon>;
export const PlayIcon = () => <Icon><path d="M5 3.5v13L16 10z" fill="currentColor" strokeLinejoin="round" /></Icon>;
export const PauseIcon = () => <Icon><path d="M7 4v12M13 4v12" strokeWidth="3" /></Icon>;
export const SunIcon = () => <Icon><circle cx="10" cy="10" r="3.5" /><path d="M10 1.5v3M10 15.5v3M1.5 10h3M15.5 10h3M4 4l2 2M14 14l2 2M16 4l-2 2M6 14l-2 2" /></Icon>;
export const MoonIcon = () => <Icon><path d="M16.5 12.5A7 7 0 0 1 7.5 3.5a7 7 0 1 0 9 9z" /></Icon>;

/** The same line styles as the arcs in the city. */
export function LineSample({ dashed }: { dashed: boolean }) {
  return (
    <svg className={`line-sample ${dashed ? 'line-in' : 'line-out'}`} viewBox="0 0 34 10" width="34" height="10" aria-hidden="true">
      <path d="M0 5h26" stroke="currentColor" strokeWidth="2" {...(dashed ? { strokeDasharray: '5 3' } : {})} />
      <path d="m25 1 8 4-8 4z" fill="currentColor" />
    </svg>
  );
}

const FORM_OUTLINES: Record<Form, string> = {
  tower: 'M3 21V11h3V6h3V2h6v4h3v5h3v10z',
  block: 'M5 21V8h5V5h4v3h5v13z',
  hall: 'M3 21v-8a9 7 0 0 1 18 0v8z',
  shed: 'M2 21v-7l10-6 10 6v7z',
  plain: 'M4 21v-9h16v9z',
};

/** Front view of each kind of building. */
export function FormIcon({ form }: { form: Form }) {
  return (
    <svg className="form-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d={FORM_OUTLINES[form]} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

/** Shaped like road signs, so the level does not depend on colour: a triangle warns, a diamond notes. */
export function SignalIcon({ level }: { level: SignalLevel }) {
  return (
    <svg className={`signal-icon signal-icon-${level}`} viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="none" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
      {level === 'warn' && <><path className="signal-plate" d="M10 2.5 18 17H2z" /><path d="M10 8v4M10 14.4v.1" /></>}
      {level === 'note' && <><path className="signal-plate" d="m10 1.5 8.5 8.5-8.5 8.5L1.5 10z" /><path d="M10 6v4.5M10 13.4v.1" /></>}
      {level === 'ok' && <path d="m4 10.5 4 4 8-9" />}
    </svg>
  );
}
