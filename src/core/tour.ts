import type { DependencyGraph } from './graph.ts';
import type { CitySnapshot, TourStop } from './types.ts';
/** 4 to 7 stops: overview, entry points, hubs, hotspots, tests. Skips a stop it has no evidence for. */
export function buildTour(_city: CitySnapshot, _graph: DependencyGraph): TourStop[] { throw new Error('not implemented'); }
