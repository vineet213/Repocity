import { baseName } from '../files.ts';
import { isLockfile } from './dependencies.ts';

// Separate from core/files.ts on purpose: a wrong guess there only affects how the city is sampled, drawn or toured, but here it would hide lines from review.

/**
 * - `derived`: lockfiles, build output, snapshots and vendored code. Nobody reviews these line by line.
 * - `support`: examples, scripts and tool configuration written in a programming language.
 */
export type FileKind = 'derived' | 'test' | 'docs' | 'source' | 'support' | 'other';

function directories(path: string): string[] {
  return path.split('/').slice(0, -1);
}

function extension(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

const SOURCE_EXTENSIONS = new Set([
  'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'vue', 'svelte', 'astro',
  'py', 'go', 'rs', 'rb', 'java', 'kt', 'scala', 'groovy', 'cs', 'fs', 'php', 'swift', 'm', 'mm',
  'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'ex', 'exs', 'erl', 'dart', 'lua', 'hs', 'clj', 'zig', 'jl', 'r', 'pl',
]);

/** Unit tests normally live inside the source file, so paths cannot show whether tests changed. */
const INLINE_TEST_EXTENSIONS = new Set(['rs', 'zig']);

export function hasInlineTests(path: string): boolean {
  return INLINE_TEST_EXTENSIONS.has(extension(path));
}

const TEST_DIRECTORY = /^(tests?|__tests__|__mocks__|__fixtures__|specs?|e2e|testing|testdata|cypress|playwright|androidTest|.*[.-]tests?)$/i;
/** Swift and Xcode targets, such as AppTests. Case-sensitive, so "contests" does not match. */
const TEST_TARGET = /^[A-Z]\w*Tests$/;
const TEST_NAME = [
  // foo.test.ts, foo_test.go, foo-spec.js, foo_spec.rb, foo.cy.ts, foo_unittest.cc, foo.test-d.ts
  /(^|[._-])(tests?|specs?|e2e|unittest|cy|test-d)\.[^.]+$/i,
  // test_foo.py, test-helpers.ts
  /^test[_-]/i,
  // FooTest.java, FooTests.cs, FooSpec.scala, FooIT.java
  /[a-z0-9](Tests?|TestCase|Spec|IT)\.(java|kt|scala|groovy|cs|fs|php|swift|m|mm|cpp|cc|hs)$/,
  /^Test[A-Z]\w*\.(java|kt|cs)$/,
  /^conftest\.py$/,
];

export function isTestPath(path: string): boolean {
  return directories(path).some((dir) => TEST_DIRECTORY.test(dir) || TEST_TARGET.test(dir)) ||
    TEST_NAME.some((pattern) => pattern.test(baseName(path)));
}

const VENDORED_DIRECTORIES = new Set(['vendor', 'node_modules', 'third_party', 'third-party', 'Pods']);
const GENERATED_NAME =
  /(\.min\.(js|css)|\.(js|mjs|cjs|css)\.map|\.bundle\.js|\.pb\.(go|cc|h)|_pb2(_grpc)?\.pyi?|\.(g|freezed)\.dart|\.designer\.cs|[._-]generated\.\w+)$/i;

function isVendored(path: string): boolean {
  return directories(path).some((dir) => VENDORED_DIRECTORIES.has(dir));
}

function isSnapshot(path: string): boolean {
  return path.endsWith('.snap') || directories(path).includes('__snapshots__');
}

/** Output that a build or code generator would overwrite. */
export function isBuildOutput(path: string): boolean {
  if (isVendored(path)) return false;
  return directories(path).some((dir) => dir === 'dist' || dir === '__generated__') || GENERATED_NAME.test(baseName(path));
}

const DOCS_EXTENSIONS = new Set(['md', 'mdx', 'markdown', 'rst', 'adoc']);
const DOCS_NAME = /^(readme|license|licence|copying|notice|changelog|changes|authors|contributors|contributing)(\.txt)?$/i;

function isDocs(path: string): boolean {
  const [top] = directories(path);
  return top === 'docs' || top === 'doc' || DOCS_EXTENSIONS.has(extension(path)) || DOCS_NAME.test(baseName(path));
}

const SUPPORT_DIRECTORY = /^(examples?|samples?|demos?|benchmarks?|\..+)$/i;
/** Only at the top: src/tools is often the product itself. */
const SUPPORT_TOP_DIRECTORY = /^(scripts|tools)$/i;
const SUPPORT_NAME = /(\.config\.[cm]?[jt]s|\.d\.[cm]?ts|\.stories\.[jt]sx?|rc\.[cm]?js)$|^(setup|noxfile)\.py$|^(gulpfile|gruntfile)\.[cm]?js$|^build\.rs$|^mix\.exs$/i;

/** What a generator or bundler may read, besides source code. */
const GENERATOR_INPUT_EXTENSIONS = new Set([
  'proto', 'thrift', 'fbs', 'avsc', 'graphql', 'gql', 'json', 'yaml', 'yml', 'toml', 'xml', 'xsd', 'sql',
  'css', 'scss', 'sass', 'less', 'styl', 'html', 'hbs', 'ejs', 'pug', 'wasm', 'svg',
]);

export function canProduceOutput(path: string, kind: FileKind): boolean {
  // Editor, CI and hook settings do not feed a build.
  if (directories(path).some((dir) => dir.startsWith('.'))) return false;
  return kind === 'source' || kind === 'support' || (kind === 'other' && GENERATOR_INPUT_EXTENSIONS.has(extension(path)));
}

export function kindOf(path: string): FileKind {
  if (isLockfile(path) || isVendored(path) || isBuildOutput(path) || isSnapshot(path)) return 'derived';
  if (isTestPath(path)) return 'test';
  if (isDocs(path)) return 'docs';
  if (!SOURCE_EXTENSIONS.has(extension(path))) return 'other';
  const parents = directories(path);
  const supporting = SUPPORT_NAME.test(baseName(path)) || SUPPORT_TOP_DIRECTORY.test(parents[0] ?? '') ||
    parents.some((dir) => SUPPORT_DIRECTORY.test(dir));
  return supporting ? 'support' : 'source';
}
