import { Component, lazy, Suspense, useCallback, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { canUseWebGl } from '../lib/webgl.ts';
import type { CityModel } from '../state/cityModel.ts';
import { useApp, type ViewMove } from '../state/store.ts';
import { useReturnFocus } from './useReturnFocus.ts';

const CityCanvas = lazy(() => import('../scene/CityCanvas.tsx'));

const MOVES: Record<string, ViewMove> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'forward', ArrowDown: 'back',
  '+': 'closer', '=': 'closer', '-': 'further', '0': 'home',
};
const SHIFT_MOVES: Record<string, ViewMove> = { ...MOVES, ArrowLeft: 'turn-left', ArrowRight: 'turn-right' };

export function Stage({ city }: { city: CityModel | null }) {
  const [attempt, setAttempt] = useState(0);
  const [isLost, setIsLost] = useState(false);
  const isTouring = useApp((state) => state.tour !== null);

  const rebuild = useCallback((): void => {
    setIsLost(false);
    setAttempt((count) => count + 1);
  }, []);
  const reportLoss = useCallback((): void => setIsLost(true), []);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey || (isTouring && event.key.startsWith('Arrow'))) return;
    const move = (event.shiftKey ? SHIFT_MOVES : MOVES)[event.key];
    if (!move) return;
    event.preventDefault();
    useApp.getState().moveView(move);
  };

  if (!canUseWebGl) return <NoCityView reason="This browser or device cannot draw 3D graphics (WebGL 2 is off or missing)." />;
  if (!city) return <div className="stage" />;
  return (
    <div
      className="stage"
      role="group"
      tabIndex={0}
      aria-label={`3D city of ${city.snapshot.meta.owner}/${city.snapshot.meta.name}. Arrow keys move, Shift with left or right turns, plus and minus zoom, 0 shows the whole city. Use Find a file to open any building.`}
      onKeyDown={onKeyDown}
    >
      <SceneBoundary key={attempt} onRetry={rebuild}>
        <Suspense fallback={null}>
          <CityCanvas city={city} onContextLost={reportLoss} onContextRestored={rebuild} />
        </Suspense>
      </SceneBoundary>
      {isLost && <LostMessage onRetry={rebuild} />}
    </div>
  );
}

function LostMessage({ onRetry }: { onRetry: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  useReturnFocus(card);
  return (
    <div ref={card} className="stage-message" role="alert">
      <h2>The browser stopped drawing the city</h2>
      <p>This happens when graphics memory runs low. It usually comes back by itself.</p>
      <button type="button" className="button button-primary" onClick={onRetry}>Draw it again</button>
    </div>
  );
}

function NoCityView({ reason, onRetry }: { reason: string; onRetry?: () => void }) {
  return (
    <div className="stage stage-flat">
      <div className="stage-message">
        <h2>The city cannot be drawn here</h2>
        <p>{reason} You can still find any file, read its connections, take the tour and check pull requests.</p>
        <div className="button-pair">
          <button type="button" className="button button-primary" onClick={() => useApp.getState().openPanel('search')}>Find a file</button>
          {onRetry && <button type="button" className="button" onClick={onRetry}>Try drawing again</button>}
        </div>
      </div>
    </div>
  );
}

interface BoundaryProps { onRetry: () => void; children: ReactNode }

class SceneBoundary extends Component<BoundaryProps, { hasFailed: boolean }> {
  override state = { hasFailed: false };

  static getDerivedStateFromError(): { hasFailed: boolean } {
    return { hasFailed: true };
  }

  override render(): ReactNode {
    if (!this.state.hasFailed) return this.props.children;
    return <NoCityView reason="Something went wrong while drawing it." onRetry={this.props.onRetry} />;
  }
}
