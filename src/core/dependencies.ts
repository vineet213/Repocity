import { isPython, isScript, MAX_PATH_LENGTH } from './files.ts';
import { EXPORT_ALL, readScript } from './lang/javascript.ts';
import { readPython } from './lang/python.ts';
import { createPythonResolver } from './lang/resolvePython.ts';
import { createScriptResolver, type FileLookup } from './lang/resolveScript.ts';
import { compareText } from './text.ts';
import type { DependencyEdge } from './types.ts';

export interface DependencyInput {
  /** Every file in the repository, so that imports resolve the way the language would. */
  paths: ReadonlySet<string>;
  /** Contents by path, including any tsconfig.json and package.json files that were read. */
  sources: ReadonlyMap<string, string>;
}

export interface DependencyResult {
  edges: DependencyEdge[];
  exports: Map<string, string[]>;
  /** Files left out because the repository needs more work than the limits allow. */
  skipped: Set<string>;
}

const MAX_IMPORTS_PER_FILE = 1000;
const MAX_SPECIFIER_LENGTH = MAX_PATH_LENGTH;
const MAX_EXPORTS_PER_FILE = 40;
const MAX_EXPORT_LENGTH = 100;
/** About a second of work. Ordinary repositories need under a million lookups. */
const MAX_LOOKUPS = 10_000_000;
const MAX_EDGES = 100_000;

interface FileReader {
  read(path: string, source: string): { targets: Iterable<string>; exports: string[] };
  isExhausted(): boolean;
}

function createReader({ paths, sources }: DependencyInput): FileReader {
  let lookups = 0;
  const files: FileLookup = {
    has(path) {
      lookups += 1;
      return lookups <= MAX_LOOKUPS && paths.has(path);
    },
  };
  const resolveScript = createScriptResolver(files, sources);
  const resolvePython = createPythonResolver(paths, files);
  return {
    isExhausted: () => lookups > MAX_LOOKUPS,
    read(path, source) {
      if (isPython(path)) {
        const { imports, exports } = readPython(source);
        return { exports, targets: imports.slice(0, MAX_IMPORTS_PER_FILE).flatMap((statement) => resolvePython(path, statement)) };
      }
      const { specifiers, exports } = readScript(source);
      const usable = specifiers.filter((specifier) => specifier.length <= MAX_SPECIFIER_LENGTH).slice(0, MAX_IMPORTS_PER_FILE);
      return { exports, targets: usable.flatMap((specifier) => resolveScript(path, specifier) ?? []) };
    },
  };
}

/** `*` comes first so that the cap on names cannot hide it. */
function capExports(names: readonly string[]): string[] {
  const usable = names.filter((name) => name.length <= MAX_EXPORT_LENGTH && name !== EXPORT_ALL);
  return (names.includes(EXPORT_ALL) ? [EXPORT_ALL, ...usable] : usable).slice(0, MAX_EXPORTS_PER_FILE);
}

/** Static import and export extraction. Reads text; never runs it. */
export function extractDependencies(input: DependencyInput): DependencyResult {
  const reader = createReader(input);
  const edges: DependencyEdge[] = [];
  const exports = new Map<string, string[]>();
  const readable = [...input.sources].filter(([path]) => isScript(path) || isPython(path)).sort(([a], [b]) => compareText(a, b));

  for (const [index, [path, source]] of readable.entries()) {
    const module = reader.read(path, source.replace(/^\ufeff/, ''));
    const targets = new Set(module.targets);
    targets.delete(path);
    if (reader.isExhausted() || edges.length + targets.size > MAX_EDGES) {
      return { edges, exports, skipped: new Set(readable.slice(index).map(([skipped]) => skipped)) };
    }
    for (const to of [...targets].sort(compareText)) edges.push({ from: path, to });
    exports.set(path, capExports(module.exports));
  }
  return { edges, exports, skipped: new Set() };
}
