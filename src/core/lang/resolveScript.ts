import { baseName, directoryOf, isIncidental, isTest } from '../files.ts';
import { isObject, parseJson, parseJsonWithComments, type JsonObject } from '../json.ts';
import { compareText } from '../text.ts';

/** Asks whether a file exists. May start to answer no once too much work has been done. */
export type FileLookup = Pick<ReadonlySet<string>, 'has'>;
export type Resolver = (importer: string, specifier: string) => string | null;

const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.d.ts', '.js', '.jsx', '.mjs', '.cjs', '.json', '.vue', '.svelte'];
/** TypeScript projects write the extension of the compiled file; the source has another one. */
const SOURCE_EXTENSIONS: readonly [compiled: string, sources: readonly string[]][] = [
  ['.js', ['.ts', '.tsx', '.d.ts', '.jsx']],
  ['.jsx', ['.tsx']],
  ['.mjs', ['.mts', '.d.mts']],
  ['.cjs', ['.cts', '.d.cts']],
];
/** First match wins. Only root configs are read: nested ones would need `extends` and `references`. */
const ROOT_CONFIGS = ['tsconfig.json', 'tsconfig.base.json', 'jsconfig.json'];
const BUILD_DIRECTORY = /^(?:dist|lib|build|esm|cjs|out)(?:\/(?:esm|cjs|types))?\//;
/** Packages in here are samples: their names may repeat those of real packages. */
const SAMPLE_DIRECTORY = /(?:^|\/)(?:examples?|demos?|fixtures|__fixtures__|templates)\//i;
const MAX_ALIASES = 200;

interface Alias { prefix: string; suffix: string; hasWildcard: boolean; targets: string[] }
interface PathConfig { baseUrl: string | null; aliases: Alias[] }
interface WorkspacePackage { directory: string; manifest: JsonObject }

export function isScriptConfig(path: string): boolean {
  if (ROOT_CONFIGS.includes(path)) return true;
  return baseName(path) === 'package.json' && !isIncidental(path) && !isTest(path) && !SAMPLE_DIRECTORY.test(path);
}

/** Joins and normalises. Null when the result climbs out of the repository. */
export function joinPath(directory: string, relative: string): string | null {
  const parts = directory === '' ? [] : directory.split('/');
  for (const part of relative.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (parts.pop() === undefined) return null;
    } else {
      parts.push(part);
    }
  }
  return parts.join('/');
}

function readPathConfig(sources: ReadonlyMap<string, string>): PathConfig {
  for (const file of ROOT_CONFIGS) {
    const config = parseJsonWithComments(sources.get(file) ?? '');
    const options = isObject(config) ? config['compilerOptions'] : null;
    if (!isObject(options)) continue;
    const { baseUrl, paths } = options;
    if (typeof baseUrl !== 'string' && !isObject(paths)) continue;
    const base = typeof baseUrl === 'string' ? joinPath('', baseUrl) : null;
    return { baseUrl: base, aliases: isObject(paths) ? readAliases(paths, base ?? '') : [] };
  }
  return { baseUrl: null, aliases: [] };
}

function readAliases(paths: JsonObject, base: string): Alias[] {
  const aliases: Alias[] = [];
  for (const [pattern, targets] of Object.entries(paths).slice(0, MAX_ALIASES)) {
    if (!Array.isArray(targets)) continue;
    const [prefix = '', suffix, ...rest] = pattern.split('*');
    if (rest.length > 0) continue;
    aliases.push({
      prefix,
      suffix: suffix ?? '',
      hasWildcard: suffix !== undefined,
      targets: targets.filter((target) => typeof target === 'string').slice(0, 10).flatMap((target) => joinPath(base, target) ?? []),
    });
  }
  // TypeScript prefers an exact key, then the longest prefix.
  return aliases.sort((a, b) => Number(a.hasWildcard) - Number(b.hasWildcard) || b.prefix.length - a.prefix.length);
}

/** Packages that live in this repository. A name declared twice is ambiguous and therefore dropped. */
function readWorkspacePackages(sources: ReadonlyMap<string, string>): Map<string, WorkspacePackage> {
  const packages = new Map<string, WorkspacePackage>();
  const ambiguous = new Set<string>();
  const manifests = [...sources.keys()].filter((path) => baseName(path) === 'package.json' && isScriptConfig(path)).sort(compareText);
  for (const path of manifests) {
    const manifest = parseJson(sources.get(path) ?? '');
    if (!isObject(manifest) || typeof manifest['name'] !== 'string') continue;
    if (packages.has(manifest['name'])) ambiguous.add(manifest['name']);
    packages.set(manifest['name'], { directory: directoryOf(path), manifest });
  }
  for (const name of ambiguous) packages.delete(name);
  return packages;
}

/** The first few file paths in an `exports` value, whatever its nesting of conditions. */
function exportTargets(value: unknown, depth = 0): string[] {
  if (typeof value === 'string') return [value];
  if (depth > 4 || !isObject(value)) return [];
  return Object.values(value).slice(0, 10).flatMap((nested) => exportTargets(nested, depth + 1)).slice(0, 10);
}

/** Paths, relative to the package, that may hold the source of its entry point or of a subpath. */
function packageCandidates(manifest: JsonObject, subpath: string): string[] {
  const { exports, main, module, source, types } = manifest;
  const key = subpath === '' ? '.' : `./${subpath}`;
  const declared = isObject(exports) && key in exports ? exportTargets(exports[key]) : [];
  if (subpath !== '') return [...withSource(declared), subpath, `src/${subpath}`];

  const isConditions = isObject(exports) && !Object.keys(exports).some((name) => name.startsWith('.'));
  if (typeof exports === 'string' || isConditions) declared.push(...exportTargets(exports));
  const legacy = [source, module, main, types].filter((value) => typeof value === 'string');
  return [...withSource([...declared, ...legacy]), 'src/index', 'index'];
}

/** Manifests point at build output, which is rarely committed, so each path is also tried under src/. */
function withSource(paths: readonly string[]): string[] {
  return paths.flatMap((path) => {
    const relative = path.replace(/^\.\//, '');
    return BUILD_DIRECTORY.test(relative) ? [relative, relative.replace(BUILD_DIRECTORY, 'src/')] : [relative];
  });
}

function splitPackageName(specifier: string): { name: string; subpath: string } {
  const parts = specifier.split('/');
  const length = specifier.startsWith('@') ? 2 : 1;
  return { name: parts.slice(0, length).join('/'), subpath: parts.slice(length).join('/') };
}

export function createScriptResolver(paths: FileLookup, sources: ReadonlyMap<string, string>): Resolver {
  const { baseUrl, aliases } = readPathConfig(sources);
  const packages = readWorkspacePackages(sources);

  const resolveFile = (path: string): string | null => {
    if (paths.has(path)) return path;
    for (const [compiled, replacements] of SOURCE_EXTENSIONS) {
      if (!path.endsWith(compiled)) continue;
      const stem = path.slice(0, -compiled.length);
      const match = replacements.find((extension) => paths.has(stem + extension));
      if (match) return stem + match;
    }
    const extension = EXTENSIONS.find((candidate) => paths.has(path + candidate));
    return extension ? path + extension : null;
  };
  const resolveIndex = (directory: string): string | null => {
    const stem = directory === '' ? 'index' : `${directory}/index`;
    const extension = EXTENSIONS.find((candidate) => paths.has(stem + candidate));
    return extension ? stem + extension : null;
  };
  const resolvePath = (path: string | null): string | null =>
    path === null ? null : ((path === '' ? null : resolveFile(path)) ?? resolveIndex(path));

  const resolveRelative = (importer: string, specifier: string): string | null => {
    const path = joinPath(directoryOf(importer), specifier);
    // './', '.', '..' and 'dir/' always mean a directory, even next to a file of the same name.
    return /(?:^|\/)\.{0,2}$/.test(specifier) ? (path === null ? null : resolveIndex(path)) : resolvePath(path);
  };

  const resolveAlias = (specifier: string): string | null => {
    const alias = aliases.find(({ prefix, suffix, hasWildcard }) => hasWildcard
      ? specifier.length >= prefix.length + suffix.length && specifier.startsWith(prefix) && specifier.endsWith(suffix)
      : specifier === prefix);
    if (!alias) return null;
    const wildcard = specifier.slice(alias.prefix.length, specifier.length - alias.suffix.length);
    for (const target of alias.targets) {
      const resolved = resolvePath(joinPath('', target.replace('*', () => wildcard)));
      if (resolved) return resolved;
    }
    return null;
  };

  const resolvePackage = (specifier: string): string | null => {
    const { name, subpath } = splitPackageName(specifier);
    const workspacePackage = packages.get(name);
    if (!workspacePackage) return null;
    for (const candidate of packageCandidates(workspacePackage.manifest, subpath)) {
      const resolved = resolvePath(joinPath(workspacePackage.directory, candidate));
      if (resolved) return resolved;
    }
    return null;
  };

  /** Bare specifiers mean the same thing in every file, and popular ones repeat hundreds of times. */
  const bareCache = new Map<string, string | null>();
  const resolveBare = (specifier: string): string | null => {
    const cached = bareCache.get(specifier);
    if (cached !== undefined) return cached;
    const resolved =
      resolveAlias(specifier) ?? (baseUrl === null ? null : resolvePath(joinPath(baseUrl, specifier))) ?? resolvePackage(specifier);
    bareCache.set(specifier, resolved);
    return resolved;
  };

  const resolveSpecifier: Resolver = (importer, specifier) => {
    if (/^\.{1,2}(?:\/|$)/.test(specifier)) return resolveRelative(importer, specifier);
    if (specifier.startsWith('/') || /^[a-z]+:/i.test(specifier)) return null;
    return resolveBare(specifier);
  };

  return (importer, specifier) => {
    const resolved = resolveSpecifier(importer, specifier);
    if (resolved) return resolved;
    // Bundlers accept './icon.svg?raw'.
    const query = specifier.indexOf('?');
    return query > 0 ? resolveSpecifier(importer, specifier.slice(0, query)) : null;
  };
}
