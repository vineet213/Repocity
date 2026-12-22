import type { ReactNode } from 'react';
import { useReducedMotion } from '../lib/useMediaQuery.ts';
import { useAmbience } from '../state/ambience.ts';
import type { CityModel, PullModel } from '../state/cityModel.ts';
import { useApp, type PanelId } from '../state/store.ts';
import { CameraIcon, GrowIcon, HomeIcon, KeyIcon, MinusIcon, PauseIcon, PlayIcon, PlusIcon, PullIcon, SearchIcon, SettingsIcon, TourIcon } from './icons.tsx';

function PanelButton({ panel, icon, label, className = '' }: { panel: PanelId; icon: ReactNode; label: string; className?: string }) {
  const isOpen = useApp((state) => state.panel === panel);
  const { openPanel, closePanel } = useApp.getState();
  return (
    <button type="button" className={`tool ${className}`} aria-label={label} title={label} aria-expanded={isOpen} onClick={() => (isOpen ? closePanel() : openPanel(panel))}>
      {icon}<span aria-hidden="true">{label}</span>
    </button>
  );
}

export function Tools({ city, pull, canReplay }: { city: CityModel | null; pull: PullModel | null; canReplay: boolean }) {
  const isTouring = useApp((state) => state.tour !== null);
  const { startTour, closePanel } = useApp.getState();
  return (
    <nav className="tools" aria-label="Tools">
      {city && (
        <>
          <PanelButton panel="search" icon={<SearchIcon />} label="Find a file" />
          <button type="button" className="tool" title="Give me a tour" aria-expanded={isTouring} onClick={() => (isTouring ? closePanel() : startTour())}>
            <TourIcon /><span>Give me a tour</span>
          </button>
          {canReplay && <PanelButton panel="replay" icon={<GrowIcon />} label="Watch it grow" />}
          {pull && <PanelButton panel="pull" icon={<PullIcon />} label="Pull request" />}
          <PanelButton panel="key" icon={<KeyIcon />} className="narrow-only" label="Map key" />
        </>
      )}
      <PanelButton panel="settings" icon={<SettingsIcon />} className="wide-only" label="Settings" />
    </nav>
  );
}

export function SettingsButton() {
  return <PanelButton panel="settings" icon={<SettingsIcon />} className="narrow-only settings-button" label="Settings" />;
}

export function ZoomControls() {
  const isPaused = useAmbience((state) => state.isPaused);
  const isSlow = useAmbience((state) => state.isSlow);
  const canMove = !useReducedMotion() && !isSlow;
  const { moveView, openPanel } = useApp.getState();
  return (
    <div className="zoom" data-covers-signs role="group" aria-label="View">
      <button type="button" className="icon-button" aria-label="Move closer" title="Move closer" onClick={() => moveView('closer')}><PlusIcon /></button>
      <button type="button" className="icon-button" aria-label="Move away" title="Move away" onClick={() => moveView('further')}><MinusIcon /></button>
      <button type="button" className="icon-button" aria-label="Show the whole city" title="Show the whole city" onClick={() => moveView('home')}><HomeIcon /></button>
      <button type="button" className="icon-button" aria-label="Save picture" title="Save picture" onClick={() => openPanel('picture')}><CameraIcon /></button>
      {canMove && (
        <button type="button" className="icon-button" aria-label={isPaused ? 'Let the water move' : 'Stop the water moving'} title={isPaused ? 'Let the water move' : 'Stop the water moving'} onClick={() => useAmbience.setState({ isPaused: !isPaused })}>
          {isPaused ? <PlayIcon /> : <PauseIcon />}
        </button>
      )}
    </div>
  );
}
