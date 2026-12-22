import { baseName, directoryOf, isCode, isIncidental, isSupport, isTest } from './files.ts';
import { walk, type DependencyGraph } from './graph.ts';
import { compareText, formatBytes, joinList, plural } from './text.ts';
import type { CitySnapshot, FileNode, TourStop } from './types.ts';

const ENTRY_NAME = /^(?:index|main|app|cli|server|mod|lib)\.(?:[cm]?[jt]sx?|py|go|rs)$|^__(?:init|main)__\.py$/;
const FOCUS_COUNT = 3;
const MIN_IMPORTERS = 2;
const MIN_CHANGES = 2;

interface Ranked { file: FileNode; score: number }

function rank(files: readonly FileNode[], score: (file: FileNode) => number, minimum: number): Ranked[] {
  return files
    .map((file) => ({ file, score: score(file) }))
    .filter((entry) => entry.score >= minimum)
    .sort((a, b) => b.score - a.score || compareText(a.file.path, b.file.path));
}

function pathsOf(ranked: readonly Ranked[]): string[] {
  return ranked.slice(0, FOCUS_COUNT).map(({ file }) => file.path);
}

/** "Next are b (4) and c (2)." Empty when there is no runner-up. */
function runnersUp(ranked: readonly Ranked[]): string {
  const next = ranked.slice(1, FOCUS_COUNT).map(({ file, score }) => `${file.path} (${score.toLocaleString('en-US')})`);
  return next.length === 0 ? '' : ` Next ${next.length === 1 ? 'is' : 'are'} ${joinList(next)}.`;
}

function overview({ meta, files, coverage }: CitySnapshot): TourStop {
  const directories = new Set<string>();
  for (const { path } of files) {
    for (let folder = directoryOf(path); folder !== '' && !directories.has(folder); folder = directoryOf(folder)) directories.add(folder);
  }
  const languages = new Map<string, number>();
  for (const { path, language } of files) {
    if (isCode(path)) languages.set(language, (languages.get(language) ?? 0) + 1);
  }
  const top = [...languages].sort((a, b) => b[1] - a[1] || compareText(a[0], b[0])).slice(0, FOCUS_COUNT);
  const shown = coverage.filesOmitted > 0 || coverage.treeTruncated ? 'This city shows' : 'has';
  const size = `${plural(files.length, 'file')} in ${plural(directories.size, 'directory', 'directories')}`;
  const sentences = [
    shown === 'has' ? `${meta.owner}/${meta.name} has ${size}.` : `${shown} ${size} from ${meta.owner}/${meta.name}, not the whole repository.`,
  ];
  const label = languages.size > top.length ? 'Most common code languages, by file count' : 'Code files by language';
  if (top.length > 0) sentences.push(`${label}: ${joinList(top.map(([name, count]) => `${name} (${count.toLocaleString('en-US')})`))}.`);
  if (coverage.sourceFiles > 0) {
    const read = coverage.sourceFilesAnalysed.toLocaleString('en-US');
    sentences.push(`Imports were read from ${read} of ${plural(coverage.sourceFiles, 'JavaScript, TypeScript or Python file')}.`);
  }
  if (top.length > 0) sentences.push('"Product code" in the next stops leaves out tests, examples, docs, scripts and generated files, judging by name and folder.');
  return { id: 'overview', title: 'Overview', body: sentences.join(' '), focus: [] };
}

function entryPoints(product: readonly FileNode[], graph: DependencyGraph): TourStop | null {
  const candidates = product
    .filter(({ path }) => ENTRY_NAME.test(baseName(path)))
    // src/ is a convention, not a level: packages/a/src/index.ts is as central as packages/a/index.js.
    .map(({ path }) => ({ path, depth: path.split('/').filter((part) => part !== 'src').length, loads: walk([path], graph.importsOf).length }))
    .filter(({ loads }) => loads > 0)
    .sort((a, b) => a.depth - b.depth || b.loads - a.loads || compareText(a.path, b.path))
    .slice(0, FOCUS_COUNT);
  const [first, ...others] = candidates;
  if (!first) return null;
  const rest = others.length === 0 ? '' : ` ${joinList(others.map(({ path }) => path))} ${others.length === 1 ? 'has a name' : 'have names'} of the same kind.`;
  return {
    id: 'entry-points',
    title: 'Where to start reading',
    body: `${first.path} has a conventional entry point name. Following its imports leads to ${plural(first.loads, 'other file')}.${rest}`,
    focus: candidates.map(({ path }) => path),
  };
}

function mostImported(product: readonly FileNode[], graph: DependencyGraph): TourStop | null {
  const ranked = rank(product, ({ path }) => graph.importedBy(path).length, MIN_IMPORTERS);
  const [first] = ranked;
  if (!first) return null;
  return {
    id: 'hubs',
    title: 'Most imported',
    body: `Among product code, ${first.file.path} is imported by the most files: ${first.score.toLocaleString('en-US')}.${runnersUp(ranked)} Changing what it exports may affect the files that import it.`,
    focus: pathsOf(ranked),
  };
}

function widestReach(product: readonly FileNode[], graph: DependencyGraph, alreadyShown: readonly string[]): TourStop | null {
  const ranked = rank(product, ({ path }) => graph.dependents([path]).length, MIN_IMPORTERS);
  const [first] = ranked;
  if (!first || alreadyShown.includes(first.file.path)) return null;
  const direct = graph.importedBy(first.file.path).length;
  return {
    id: 'reach',
    title: 'Widest reach',
    body: `${first.file.path} is imported directly by ${plural(direct, 'file')}. Counting indirect imports, ${plural(first.score, 'file')} depend on it. No other product code has more.`,
    focus: [first.file.path, ...graph.importedBy(first.file.path).slice(0, FOCUS_COUNT - 1)],
  };
}

function mostChanged(product: readonly FileNode[], commitsSampled: number): TourStop | null {
  const ranked = rank(product, ({ changes }) => changes, MIN_CHANGES);
  const [first] = ranked;
  if (!first) return null;
  return {
    id: 'hotspots',
    title: 'Most changed',
    body: `Among product code, ${first.file.path} changed most often: in ${first.score.toLocaleString('en-US')} of the last ${plural(commitsSampled, 'sampled commit')}.${runnersUp(ranked)}`,
    focus: pathsOf(ranked),
  };
}

function largest(product: readonly FileNode[]): TourStop | null {
  const ranked = rank(product, ({ size }) => size, 1);
  const [first, second] = ranked;
  if (!first || !second) return null;
  const { path, lines, size } = first.file;
  const length = lines === null ? formatBytes(size) : `${plural(lines, 'line')} (${formatBytes(size)})`;
  return {
    id: 'largest',
    title: 'Largest file',
    body: `Among product code, ${path} is the largest file: ${length}. Next is ${second.file.path} at ${formatBytes(second.file.size)}.`,
    focus: [path, second.file.path],
  };
}

function tests(files: readonly FileNode[], graph: DependencyGraph): TourStop | null {
  const testFiles = files.filter(({ path }) => isTest(path) && isCode(path) && !isIncidental(path));
  const ranked = rank(testFiles, ({ path }) => graph.importsOf(path).length, 0);
  const [first] = ranked;
  if (!first) return null;
  const imports = first.score > 0
    ? ` ${first.file.path} imports ${plural(first.score, 'file')} from this repository, and no other test imports more.`
    : '';
  return {
    id: 'tests',
    title: 'Tests',
    body: `${plural(testFiles.length, 'code file')} ${testFiles.length === 1 ? 'is a test' : 'are tests'} or test support, judging by name and folder.${imports}`,
    focus: pathsOf(ranked),
  };
}

/** 4 to 7 stops: overview, entry points, hubs, hotspots, tests. Skips a stop it has no evidence for. */
export function buildTour(city: CitySnapshot, graph: DependencyGraph): TourStop[] {
  const product = city.files.filter(({ path }) => isCode(path) && !isIncidental(path) && !isTest(path) && !isSupport(path));
  const hubs = mostImported(product, graph);
  return [
    overview(city),
    entryPoints(product, graph),
    hubs,
    widestReach(product, graph, hubs?.focus ?? []),
    mostChanged(product, city.coverage.commitsSampled),
    largest(product),
    tests(city.files, graph),
  ].filter((stop) => stop !== null);
}
