import { useEffect, useMemo } from 'react';
import { useIsWide } from './lib/useMediaQuery.ts';
import { canUseWebGl } from './lib/webgl.ts';
import { endOpening } from './state/ambience.ts';
import { startRouting } from './state/loader.ts';
import { timelineOf, type Timeline } from './state/replay.ts';
import { useApp } from './state/store.ts';
import { useTime } from './state/timeOfDay.ts';
import { AddressForm } from './ui/AddressForm.tsx';
import { SettingsButton, Tools, ZoomControls } from './ui/Controls.tsx';
import { FilePanel } from './ui/FilePanel.tsx';
import { Welcome } from './ui/Welcome.tsx';
import { Introduction } from './ui/Introduction.tsx';
import { LoadingScreen } from './ui/LoadingScreen.tsx';
import { LoadAnnouncement, LoadStatus } from './ui/LoadStatus.tsx';
import { CompactKey, MapKeyCard, MapKeyPanel } from './ui/MapKey.tsx';
import { NamePlate } from './ui/NamePlate.tsx';
import { PicturePanel } from './ui/PicturePanel.tsx';
import { PullPanel } from './ui/PullPanel.tsx';
import { ReplayBar } from './ui/ReplayBar.tsx';
import { SearchPanel } from './ui/SearchPanel.tsx';
import { SettingsPanel } from './ui/SettingsPanel.tsx';
import { Stage } from './ui/Stage.tsx';
import { TimeDial } from './ui/TimeDial.tsx';
import { TourPanel } from './ui/TourPanel.tsx';
import { useShortcuts } from './ui/useShortcuts.ts';

export function App() {
  const city = useApp((state) => state.city);
  const pull = useApp((state) => state.pull);
  const panel = useApp((state) => state.panel);
  const isWide = useIsWide();
  const isIntroduced = useApp((state) => state.isIntroduced);
  const loadStatus = useApp((state) => state.load.status);
  // A pull request adds files that have no history yet, so its city cannot be replayed.
  const timeline = useMemo(() => (city && !pull ? timelineOf(city) : null), [city, pull]);
  useEffect(startRouting, []);
  useOpeningInterruption();
  useShortcuts();
  useDocumentTitle();
  useThemeColor();

  const isNew = city !== null && !pull && canUseWebGl && !isIntroduced && loadStatus === 'idle';
  // A shared link leads straight to its city, with a short note instead of the welcome.
  const isStartPage = /^#?\/?$/.test(window.location.hash);
  const introduction = isNew && !isStartPage && <Introduction city={city} />;

  return (
    <div className="app" data-panel={panel ?? 'none'} data-load={loadStatus}>
      <header className="bar">
        <a className="wordmark" href="#/" aria-label="RepoCity">
          <img src="./favicon.svg" alt="" width="28" height="28" />
          <span>RepoCity</span>
        </a>
        <AddressForm />
        <Tools city={city} pull={pull} canReplay={timeline !== null && canUseWebGl} />
        {isWide && <TimeDial />}
        <SettingsButton />
      </header>
      <main>
        <LoadAnnouncement />
        <Stage city={city} />
        <LoadingScreen />
        <div className="left-column">
          {city && <NamePlate city={city} pull={pull} />}
          {!isWide && introduction}
          <LoadStatus />
          {city && isWide && <aside className="key-card" data-covers-signs aria-label="Map key">{introduction}<MapKeyCard city={city} pull={pull} /></aside>}
        </div>
        {city && !isWide && (
          <div className="corner-card" data-covers-signs>
            <TimeDial />
            <CompactKey city={city} pull={pull} />
          </div>
        )}
        {city && <ZoomControls />}
        <OpenPanel timeline={timeline} />
        {isNew && isStartPage && <Welcome canReplay={timeline !== null} />}
      </main>
    </div>
  );
}

function OpenPanel({ timeline }: { timeline: Timeline | null }) {
  const panel = useApp((state) => state.panel);
  const city = useApp((state) => state.city);
  const pull = useApp((state) => state.pull);
  const selected = useApp((state) => state.selected);
  if (panel === 'settings') return <SettingsPanel />;
  if (!city) return null;
  switch (panel) {
    case 'search': return <SearchPanel city={city} />;
    case 'key': return <MapKeyPanel city={city} pull={pull} />;
    case 'tour': return <TourPanel />;
    case 'pull': return pull && <PullPanel city={city} pull={pull} />;
    case 'file': return selected && <FilePanel city={city} pull={pull} path={selected} />;
    case 'replay': return timeline && <ReplayBar timeline={timeline} />;
    case 'picture': return <PicturePanel city={city} />;
    case null: return null;
  }
}

function useDocumentTitle(): void {
  const title = useApp(({ city, pull }) => {
    if (!city) return 'RepoCity';
    const repo = `${city.snapshot.meta.owner}/${city.snapshot.meta.name}`;
    return pull ? `Pull request ${pull.pr.number} in ${repo}, RepoCity` : `${repo}, RepoCity`;
  });
  useEffect(() => { document.title = title; }, [title]);
}

/** Browser chrome takes the colour of the bar. */
function useThemeColor(): void {
  const theme = useTime((state) => state.theme);
  useEffect(() => {
    const paper = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', paper);
  }, [theme]);
}

function useOpeningInterruption(): void {
  useEffect(() => {
    const inputs = ['pointerdown', 'wheel', 'keydown', 'touchstart'] as const;
    for (const input of inputs) window.addEventListener(input, endOpening, { passive: true });
    return () => { for (const input of inputs) window.removeEventListener(input, endOpening); };
  }, []);
}
