import { isPython, isScript } from './files.ts';
import { readScript } from './lang/javascript.ts';
import { readPython } from './lang/python.ts';
import { createPythonResolver } from './lang/resolvePython.ts';
import { createScriptResolver } from './lang/resolveScript.ts';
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
}

const MAX_IMPORTS_PER_FILE = 1000;
const MAX_EXPORTS_PER_FILE = 40;
const MAX_EXPORT_LENGTH = 100;

/** Static import and export extraction. Reads text; never runs it. */
export function extractDependencies({ paths, sources }: DependencyInput): DependencyResult {
  const resolveScript = createScriptResolver(paths, sources);
  const resolvePython = createPythonResolver(paths);
  const edges: DependencyEdge[] = [];
  const exports = new Map<string, string[]>();

  for (const [path, source] of [...sources].sort(([a], [b]) => compareText(a, b))) {
    const targets = new Set<string>();
    let names: string[];
    if (isScript(path)) {
      const module = readScript(source);
      names = module.exports;
      for (const specifier of module.specifiers.slice(0, MAX_IMPORTS_PER_FILE)) {
        const target = resolveScript(path, specifier);
        if (target) targets.add(target);
      }
    } else if (isPython(path)) {
      const module = readPython(source);
      names = module.exports;
      for (const statement of module.imports.slice(0, MAX_IMPORTS_PER_FILE)) {
        for (const target of resolvePython(path, statement)) targets.add(target);
      }
    } else {
      continue;
    }
    targets.delete(path);
    for (const to of [...targets].sort(compareText)) edges.push({ from: path, to });
    exports.set(path, names.filter((name) => name.length <= MAX_EXPORT_LENGTH).slice(0, MAX_EXPORTS_PER_FILE));
  }
  return { edges, exports };
}
