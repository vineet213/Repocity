import { Component, lazy, Suspense, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { CityModel } from '../state/cityModel.ts';
import { useApp, type ViewMove } from '../state/store.ts';

const CityCanvas = lazy(() => import('../scene/CityCanvas.tsx'));

const canUseWebGl = ((): boolean => {
  const context = document.createElement('canvas').getContext('webgl2');
  context?.getExtension('WEBGL_lose_context')?.loseContext();
  return context !== null;
})();

const MOVES: Record<string, ViewMove> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'forward', ArrowDown: 'back',
  '+': 'closer', '=': 'closer', '-': 'further', '0': 'home',
};
const SHIFT_MOVES: Record<string, ViewMove> = { ...MOVES, ArrowLeft: 'turn-left', ArrowRight: 'turn-right' };

export function Stage({ city }: { city: CityModel | null }) {
  const [attempt, setAttempt] = useState(0);
  const [isLost, setIsLost] = useState(false);
  const isTouring = useApp((state) => state.tour !== null);

  const rebuild = (): void => {
    setIsLost(false);
    setAttempt((count) => count + 1);
  };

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
          <CityCanvas city={city} onContextLost={() => setIsLost(true)} onContextRestored={rebuild} />
        </Suspense>
      </SceneBoundary>
      {isLost && (
        <div className="stage-message" role="alert">
          <h2>The browser stopped drawing the city</h2>
          <p>This happens when graphics memory runs low. It usually comes back by itself.</p>
          <button type="button" className="button button-primary" onClick={rebuild}>Draw it again</button>
        </div>
      )}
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
