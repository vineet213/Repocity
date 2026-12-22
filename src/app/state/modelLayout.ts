import { layoutCity } from '../../core/layout.ts';
import type { Building, CityLayout, FileNode } from '../../core/types.ts';

/** Share of a plot the model building covers. The rest is street, which is what makes blocks readable. */
const PLOT_COVERAGE = 0.86;
/** Above this many files, plots are so narrow that full-height buildings would look like needles. */
const CROWDED_FILES = 600;
/** Below this many files, buildings may grow into their empty plots. */
const SPARSE_FILES = 60;
const GROWTH_STEPS = [2.6, 2.2, 1.8, 1.5, 1.25];

/** The core's layout, tuned for looks. Order is kept, so a taller building is still a larger file. */
export function layoutModel(files: readonly FileNode[]): CityLayout {
  const layout = layoutCity(files);
  const squash = Math.min(1, (CROWDED_FILES / Math.max(1, files.length)) ** 0.35);
  const buildings = layout.buildings.map((building) => ({
    ...building,
    width: building.width * PLOT_COVERAGE,
    depth: building.depth * PLOT_COVERAGE,
    height: stretch(building.height) * squash,
  }));
  return { ...layout, buildings: files.length < SPARSE_FILES ? growIntoPlots(buildings, layout) : buildings };
}

/** Exaggerates the skyline, more gently towards the top. */
function stretch(height: number): number {
  const bend = 12;
  return height <= bend ? height * (0.7 + 0.11 * height) : bend * (0.7 + 0.11 * bend) + (height - bend) * 1.2;
}

/** The largest step at which every building still stands clear of its neighbours and the slab edges. */
function growIntoPlots(buildings: Building[], { districts }: CityLayout): Building[] {
  for (const step of GROWTH_STEPS) {
    const grown = buildings.map((building) => ({ ...building, width: building.width * step, depth: building.depth * step, height: building.height * step ** 0.8 }));
    const isClear = grown.every((building, index) =>
      grown.every((other, otherIndex) => index === otherIndex || !touches(building, other))
      && districts.every((district) => (building.path.startsWith(district.path && `${district.path}/`) ? fitsInside(building, district) : !touches(building, district))));
    if (isClear) return grown;
  }
  return buildings;
}

interface Footprint { x: number; z: number; width: number; depth: number }
const STREET = 1.5;

const touches = (a: Footprint, b: Footprint): boolean =>
  Math.abs(a.x - b.x) < (a.width + b.width) / 2 + STREET && Math.abs(a.z - b.z) < (a.depth + b.depth) / 2 + STREET;

const fitsInside = (inner: Footprint, outer: Footprint): boolean =>
  Math.abs(inner.x - outer.x) + inner.width / 2 + STREET <= outer.width / 2
  && Math.abs(inner.z - outer.z) + inner.depth / 2 + STREET <= outer.depth / 2;
