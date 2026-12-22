import { Canvas } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { baseName } from '../lib/format.ts';
import { useIsWide } from '../lib/useMediaQuery.ts';
import type { CityModel } from '../state/cityModel.ts';
import { useAmbience } from '../state/ambience.ts';
import { useReplay } from '../state/replay.ts';
import { useApp } from '../state/store.ts';
import { useTime } from '../state/timeOfDay.ts';
import { AdaptiveQuality } from './AdaptiveQuality.tsx';
import { AmbientClock } from './AmbientClock.tsx';
import { SelectionArcs } from './Arcs.tsx';
import { createAtmosphere } from './atmosphere.ts';
import { Buildings } from './Buildings.tsx';
import { CameraRig } from './CameraRig.tsx';
import { ContextWatcher } from './ContextWatcher.tsx';
import { Ground } from './Ground.tsx';
import { Lighting } from './Lighting.tsx';
import { readScenery, type Emphasis } from './palette.ts';
import { PictureTaker } from './PictureTaker.tsx';
import { Sky } from './Sky.tsx';
import { SignLayer, SignProjector } from './SignLayer.tsx';
import { buildingSign, districtSigns, type Sign } from './signPlan.ts';

const DISTRICT_SIGNS = { wide: 10, narrow: 5 };

interface Props { city: CityModel; onContextLost: () => void; onContextRestored: () => void }

export default function CityCanvas({ city, onContextLost, onContextRestored }: Props) {
  const pull = useApp((state) => state.pull);
  const selected = useApp((state) => state.selected);
  const hovered = useApp((state) => state.hovered);
  const tourFocus = useApp((state) => state.tour?.stops[state.tour.index]?.focus ?? null);
  const theme = useTime((state) => state.theme);
  const scenery = useMemo(() => readScenery(theme), [theme]);
  const atmosphere = useMemo(() => createAtmosphere(readScenery('day')), []);
  const isHome = useRef(true);
  const elements = useRef(new Map<string, HTMLElement>());

  const emphasis = useMemo<Emphasis>(() => ({ selected, hovered, spotlit: new Set(tourFocus), focus: focusOf(city, selected, tourFocus) }), [city, selected, hovered, tourFocus]);
  const signs = useSigns(city, selected, hovered, tourFocus);

  return (
    <>
      <Canvas
        className="canvas"
        frameloop="demand"
        shadows="percentage"
        flat
        dpr={[1, 2]}
        camera={{ fov: 28 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onPointerMissed={(event) => { if (event.type === 'click' && useApp.getState().selected) useApp.getState().select(null); }}
      >
        <Sky atmosphere={atmosphere} />
        <Lighting city={city} atmosphere={atmosphere} />
        <Ground city={city} scenery={scenery} atmosphere={atmosphere} />
        <Buildings city={city} pull={pull} emphasis={emphasis} scenery={scenery} atmosphere={atmosphere} />
        {selected && <SelectionArcs city={city} path={selected} scenery={scenery} />}
        <CameraRig city={city} selected={selected} focus={tourFocus} isHome={isHome} />
        <PictureTaker city={city} isHome={isHome} />
        <SignProjector signs={signs} elements={elements} />
        <AmbientClock atmosphere={atmosphere} />
        <ContextWatcher onLost={onContextLost} onRestored={onContextRestored} />
        <AdaptiveQuality />
      </Canvas>
      <SignLayer signs={signs} elements={elements} />
    </>
  );
}

/** Buildings that keep their colour while the rest recede. Null when none should recede. */
function focusOf(city: CityModel, selected: string | null, tourFocus: readonly string[] | null): ReadonlySet<string> | null {
  if (tourFocus) return tourFocus.length > 0 ? new Set(tourFocus) : null;
  if (!selected) return null;
  return new Set([selected, ...city.graph.importsOf(selected), ...city.graph.importedBy(selected)]);
}

function useSigns(city: CityModel, selected: string | null, hovered: string | null, tourFocus: readonly string[] | null): Sign[] {
  const isWide = useIsWide();
  const districts = useMemo(() => districtSigns(city, isWide ? DISTRICT_SIGNS.wide : DISTRICT_SIGNS.narrow), [city, isWide]);
  const isOpening = useAmbience((state) => state.isOpening);
  const isReplaying = useReplay((state) => state.timeline !== null);
  const areHidden = isOpening || isReplaying;
  return useMemo(() => {
    if (areHidden) return [];
    const named = new Map<string, string>();
    if (selected) named.set(selected, baseName(selected));
    for (const path of tourFocus ?? []) named.set(path, baseName(path));
    if (hovered) named.set(hovered, hovered);
    const buildings = [...named].map(([path, text]) => buildingSign(city, path, text)).filter((sign) => sign !== null);
    return tourFocus?.length || selected ? buildings : [...buildings, ...districts];
  }, [city, districts, selected, hovered, tourFocus, areHidden]);
}
