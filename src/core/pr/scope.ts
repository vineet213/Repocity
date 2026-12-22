import type { DependencyGraph } from '../graph.ts';

/** Directories that only hold projects or modules. Their children are the real areas. */
const CONTAINER_DIRECTORIES = new Set([
  'packages', 'apps', 'libs', 'modules', 'crates', 'services', 'plugins', 'extensions', 'projects', 'workspaces',
  'src', 'lib', 'pkg', 'internal', 'cmd', 'app',
]);

/** `graphPaths` are the names the dependency graph may know the file by, including its path before a rename. */
export interface AreaChange { path: string; graphPaths: readonly string[]; lines: number }
export interface Area { name: string; paths: string[]; graphPaths: string[]; lines: number }

function areaName(path: string): string {
  const directories = path.split('/').slice(0, -1);
  const [first, second] = directories;
  if (first === undefined) return '';
  return second !== undefined && CONTAINER_DIRECTORIES.has(first) ? `${first}/${second}` : first;
}

/** Files directly in the root or in a container such as src/ belong to no area in particular. */
function belongsToArea(name: string): boolean {
  return name !== '' && !CONTAINER_DIRECTORIES.has(name);
}

export function groupByArea(changes: readonly AreaChange[]): Area[] {
  const areas = new Map<string, Area>();
  for (const { path, graphPaths, lines } of changes) {
    const name = areaName(path);
    if (!belongsToArea(name)) continue;
    const area = areas.get(name) ?? { name, paths: [], graphPaths: [], lines: 0 };
    area.paths.push(path);
    area.graphPaths.push(...graphPaths);
    area.lines += lines;
    areas.set(name, area);
  }
  return [...areas.values()];
}

/** Areas the graph has no edges for, such as new files or languages it cannot read, are left out. */
export function areasInGraph(areas: readonly Area[], graph: DependencyGraph): Area[] {
  return areas.filter((area) =>
    area.graphPaths.some((path) => graph.importsOf(path).length > 0 || graph.importedBy(path).length > 0));
}

/**
 * Merges areas where one depends on a changed file of the other, directly or
 * through other files. What remains are parts of the change with no path between them.
 */
export function unrelatedGroups(areas: readonly Area[], graph: DependencyGraph): Area[][] {
  let groups = areas.map((area) => [area]);
  for (const area of areas) {
    const reached = new Set(graph.dependents(area.graphPaths).map(({ path }) => areaName(path)));
    const connected = groups.filter((group) => group.some(({ name }) => name === area.name || reached.has(name)));
    groups = [...groups.filter((group) => !connected.includes(group)), connected.flat()];
  }
  return groups;
}
