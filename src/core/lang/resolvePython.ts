import { baseName, directoryOf } from '../files.ts';
import type { PythonImport } from './python.ts';

const INIT_FILES = ['__init__.py', '__init__.pyi'];

function join(directory: string, name: string): string {
  return directory === '' ? name : `${directory}/${name}`;
}

/** Maps an import statement to the files it loads. Third-party modules map to nothing. */
export type PythonResolver = (importer: string, statement: PythonImport) => string[];

export function createPythonResolver(paths: ReadonlySet<string>): PythonResolver {
  const isPackage = (directory: string): boolean => INIT_FILES.some((init) => paths.has(join(directory, init)));

  /** For each top-level package, the directories that contain it: '' or 'src' in most repositories. */
  const packageRoots = new Map<string, Set<string>>();
  for (const path of paths) {
    if (baseName(path) !== '__init__.py') continue;
    const directory = directoryOf(path);
    const parent = directoryOf(directory);
    if (directory === '' || (parent !== '' && isPackage(parent))) continue;
    const roots = packageRoots.get(baseName(directory));
    if (roots) roots.add(parent);
    else packageRoots.set(baseName(directory), new Set([parent]));
  }

  const resolveModule = (directory: string, module: readonly string[]): string | null => {
    const path = module.reduce(join, directory);
    const candidates = [...INIT_FILES.map((init) => join(path, init)), `${path}.py`, `${path}.pyi`];
    return candidates.find((candidate) => paths.has(candidate)) ?? null;
  };

  const resolveFrom = (directory: string, { module, names }: PythonImport): string[] => {
    const self = resolveModule(directory, module);
    if (names === null) return self ? [self] : [];
    const found = new Set<string>();
    for (const name of names) {
      const target = (name === '*' ? null : resolveModule(directory, [...module, name])) ?? self;
      if (target) found.add(target);
    }
    return [...found];
  };

  /** Where Python might look, most likely first. */
  const searchRoots = (importer: string, topLevel: string): Set<string> => {
    const roots = new Set<string>();
    const ownDirectory = directoryOf(importer);
    // A script or a test sees its siblings. A module inside a package does not.
    if (!isPackage(ownDirectory)) roots.add(ownDirectory);
    const known = packageRoots.get(topLevel) ?? new Set<string>();
    for (let ancestor = ownDirectory; ancestor !== ''; ancestor = directoryOf(ancestor)) {
      if (known.has(ancestor)) roots.add(ancestor);
    }
    roots.add('').add('src');
    // A package that exists twice elsewhere is ambiguous, so no edge is better than a wrong one.
    const [onlyRoot, second] = known;
    if (onlyRoot !== undefined && second === undefined) roots.add(onlyRoot);
    return roots;
  };

  return (importer, statement) => {
    if (statement.level === 0) {
      for (const root of searchRoots(importer, statement.module[0] ?? '')) {
        const found = resolveFrom(root, statement);
        if (found.length > 0) return found;
      }
      return [];
    }
    let directory = directoryOf(importer);
    for (let level = 1; level < statement.level; level += 1) {
      if (directory === '') return [];
      directory = directoryOf(directory);
    }
    return resolveFrom(directory, statement);
  };
}
