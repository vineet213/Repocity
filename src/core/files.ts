const CODE_LANGUAGES: Record<string, string> = {
  ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript',
  js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  py: 'Python', pyi: 'Python', pyx: 'Python',
  go: 'Go', rs: 'Rust', java: 'Java', kt: 'Kotlin', kts: 'Kotlin', scala: 'Scala', groovy: 'Groovy',
  c: 'C', h: 'C', cc: 'C++', cpp: 'C++', cxx: 'C++', hpp: 'C++', hh: 'C++', cs: 'C#', fs: 'F#',
  rb: 'Ruby', php: 'PHP', swift: 'Swift', m: 'Objective-C', mm: 'Objective-C', dart: 'Dart',
  ex: 'Elixir', exs: 'Elixir', erl: 'Erlang', hs: 'Haskell', ml: 'OCaml', clj: 'Clojure', lua: 'Lua',
  r: 'R', jl: 'Julia', zig: 'Zig', nim: 'Nim', pl: 'Perl', sol: 'Solidity',
  sh: 'Shell', bash: 'Shell', zsh: 'Shell', ps1: 'PowerShell', sql: 'SQL',
  vue: 'Vue', svelte: 'Svelte', astro: 'Astro', glsl: 'GLSL', wgsl: 'WGSL',
};

const OTHER_LANGUAGES: Record<string, string> = {
  html: 'HTML', htm: 'HTML', css: 'CSS', scss: 'CSS', sass: 'CSS', less: 'CSS',
  json: 'JSON', jsonc: 'JSON', json5: 'JSON', yml: 'YAML', yaml: 'YAML', toml: 'TOML', xml: 'XML',
  md: 'Markdown', mdx: 'Markdown', rst: 'reStructuredText',
};

const CODE_BY_EXTENSION = new Map(Object.entries(CODE_LANGUAGES));
const OTHER_BY_EXTENSION = new Map(Object.entries(OTHER_LANGUAGES));

const SCRIPT_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const PYTHON_FILE = /\.pyi?$/i;

const INCIDENTAL_DIRECTORIES = new Set([
  'node_modules', 'bower_components', 'vendor', 'vendors', 'vendored', '_vendor', 'third_party', 'third-party',
  'dist', 'generated', '__generated__', '__snapshots__', '.yarn',
]);
const LOCK_FILES = new Set(['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'bun.lockb', 'go.sum']);
const INCIDENTAL_NAME = /\.lock$|\.map$|\.snap$|[.-]min\.(?:[cm]?js|css)$|\.(?:generated|gen)\.[a-z]+$|_pb2(?:_grpc)?\.pyi?$|\.pb\.go$/i;

const TEST_DIRECTORIES = new Set(['test', 'tests', '__tests__', 'spec', 'specs', 'e2e', 'runtime-tests', 'integration-tests']);
const TEST_NAME = /[.-](?:test|spec)\.[a-z]+$|^test_.*\.py$|_test\.(?:py|go|rb|exs|dart)$|(?:Test|Tests|Spec)\.(?:java|kt|cs|swift|scala)$|^conftest\.py$/;
const SUPPORT_DIRECTORIES = new Set([
  'example', 'examples', 'docs', 'doc', 'demo', 'demos', 'benchmark', 'benchmarks', 'bench', 'fixtures', '__fixtures__',
  'scripts', 'website', '.github', 'templates', '__benchmarks__', 'playground', 'playgrounds', 'packages-private',
]);

export const MAX_PATH_LENGTH = 1024;
export const MAX_PATH_DEPTH = 64;

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function directoryOf(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf('/')));
}

/** Lower case, without the dot. Empty when there is none. */
export function extensionOf(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

function hasDirectory(path: string, names: ReadonlySet<string>): boolean {
  return path.split('/').slice(0, -1).some((part) => names.has(part.toLowerCase()));
}

export function languageOf(path: string): string {
  const extension = extensionOf(path);
  return CODE_BY_EXTENSION.get(extension) ?? OTHER_BY_EXTENSION.get(extension) ?? 'Other';
}

export function isCode(path: string): boolean {
  return CODE_BY_EXTENSION.has(extensionOf(path));
}

export function isScript(path: string): boolean {
  return SCRIPT_FILE.test(path);
}

export function isPython(path: string): boolean {
  return PYTHON_FILE.test(path);
}

/** True for languages whose imports RepoCity can read. */
export function hasReadableImports(path: string): boolean {
  return isScript(path) || isPython(path);
}

/** Vendored, generated, minified and lock files: in the repository, but nobody edits them by hand. */
export function isIncidental(path: string): boolean {
  const name = baseName(path);
  return LOCK_FILES.has(name) || INCIDENTAL_NAME.test(name) || hasDirectory(path, INCIDENTAL_DIRECTORIES);
}

export function isTest(path: string): boolean {
  return TEST_NAME.test(baseName(path)) || hasDirectory(path, TEST_DIRECTORIES);
}

/** Examples, documentation and tooling, as opposed to the product itself. */
export function isSupport(path: string): boolean {
  return hasDirectory(path, SUPPORT_DIRECTORIES);
}

/** Half of a UTF-16 pair. It cannot be encoded, so building a URL from it throws. */
const LONE_SURROGATE = /\p{Surrogate}/gu;

function hasLoneSurrogate(value: string): boolean {
  return value.search(LONE_SURROGATE) >= 0;
}

export function replaceLoneSurrogates(value: string): string {
  return value.replace(LONE_SURROGATE, '\ufffd');
}

/** A normalised repo-relative path that cannot climb out of the repository. */
export function isRepoPath(path: string): boolean {
  if (path === '' || path.length > MAX_PATH_LENGTH) return false;
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is being rejected
  if (/[\u0000-\u001f\u007f]/.test(path) || hasLoneSurrogate(path)) return false;
  const parts = path.split('/');
  return parts.length <= MAX_PATH_DEPTH && parts.every((part) => part !== '' && part !== '.' && part !== '..');
}
