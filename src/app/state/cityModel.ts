import { hasReadableImports, isCode } from '../../core/files.ts';
import { createGraph, type DependencyGraph } from '../../core/graph.ts';
import { analyzePullRequest } from '../../core/pr/analyze.ts';
import type { Building, CityLayout, CitySnapshot, FileNode, PrReport, PullFile, PullRequest } from '../../core/types.ts';
import { dirName } from '../lib/format.ts';
import { layoutModel } from './modelLayout.ts';

export interface CityModel {
  snapshot: CitySnapshot;
  layout: CityLayout;
  graph: DependencyGraph;
  files: ReadonlyMap<string, FileNode>;
  buildings: ReadonlyMap<string, Building>;
  /** Nesting level of the slab each building stands on. */
  levels: ReadonlyMap<string, number>;
  /** Changes that count as hottest: the highest in the city, but never so few that one commit looks like a hotspot. */
  maxChanges: number;
}

/** How a pull request touches one building. */
export type PullMark =
  | { kind: 'added' | 'modified' | 'removed'; file: PullFile }
  | { kind: 'impacted'; distance: number };

export interface PullModel {
  pr: PullRequest;
  report: PrReport;
  marks: ReadonlyMap<string, PullMark>;
  /** Whether dependents of the changed files can be known. `partial` when some are in languages whose imports are not read. */
  impact: 'known' | 'partial' | 'unknown';
  /** Changed files with no building, for example removed ones. */
  missing: PullFile[];
  /** Added files drawn where they would land, although they are not in the pinned commit. */
  planned: ReadonlySet<string>;
}

/** Only used to give a not-yet-merged file a plausible footprint. The legend says so. */
const ESTIMATED_BYTES_PER_LINE = 32;

const FEWEST_CHANGES_FOR_FULL_HEAT = 4;

export function buildCity(snapshot: CitySnapshot): CityModel {
  const layout = layoutModel(snapshot.files);
  const districtLevels = new Map(layout.districts.map((district) => [district.path, district.level]));
  const levels = new Map<string, number>();
  for (const { path } of layout.buildings) {
    let directory = dirName(path);
    while (directory && !districtLevels.has(directory)) directory = dirName(directory);
    levels.set(path, districtLevels.get(directory) ?? 0);
  }
  return {
    snapshot,
    layout,
    graph: createGraph(snapshot.edges),
    files: new Map(snapshot.files.map((file) => [file.path, file])),
    buildings: new Map(layout.buildings.map((building) => [building.path, building])),
    levels,
    maxChanges: snapshot.files.reduce((max, file) => Math.max(max, file.changes), FEWEST_CHANGES_FOR_FULL_HEAT),
  };
}

export function buildPullCity(snapshot: CitySnapshot, pr: PullRequest): { city: CityModel; pull: PullModel } {
  const existing = new Set(snapshot.files.map((file) => file.path));
  const plannedFiles = pr.files.filter((file) => file.status === 'added' && !existing.has(file.path));
  const city = buildCity({ ...snapshot, files: [...snapshot.files, ...plannedFiles.map(toPlannedNode)] });

  const graphKnown = snapshot.coverage.sourceFilesAnalysed > 0;
  const report = analyzePullRequest(pr, graphKnown ? city.graph : null);

  const marks = new Map<string, PullMark>();
  for (const { path, distance } of report.impacted) marks.set(path, { kind: 'impacted', distance });
  for (const file of pr.files) {
    marks.set(file.path, { kind: markKind(file), file });
    // An open rename still stands under its old name.
    if (file.previousPath !== undefined && !city.buildings.has(file.path)) marks.set(file.previousPath, { kind: 'modified', file });
  }

  return {
    city,
    pull: {
      pr,
      report,
      marks,
      impact: report.impactKnown ? impactOf(pr.files) : 'unknown',
      missing: pr.files.filter((file) => !city.buildings.has(file.path)),
      planned: new Set(plannedFiles.map((file) => file.path)),
    },
  };
}

function impactOf(files: readonly PullFile[]): PullModel['impact'] {
  const isUnread = ({ path }: PullFile): boolean => isCode(path) && !hasReadableImports(path);
  if (!files.some(isUnread)) return 'known';
  return files.some(({ path }) => hasReadableImports(path)) ? 'partial' : 'unknown';
}

function toPlannedNode(file: PullFile): FileNode {
  return { path: file.path, size: Math.max(1, file.additions) * ESTIMATED_BYTES_PER_LINE, language: 'Other', changes: 0, lines: file.additions, exports: [] };
}

function markKind(file: PullFile): 'added' | 'modified' | 'removed' {
  return file.status === 'added' || file.status === 'removed' ? file.status : 'modified';
}
