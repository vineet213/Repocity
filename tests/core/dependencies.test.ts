import { describe, expect, it } from 'vitest';
import { extractDependencies } from '../../src/core/dependencies.ts';

/** Each file is given by its contents. Returns edges as "from > to". */
function edgesOf(files: Record<string, string>): string[] {
  return resultOf(files).edges.map(({ from, to }) => `${from} > ${to}`);
}

function resultOf(files: Record<string, string>) {
  return extractDependencies({ paths: new Set(Object.keys(files)), sources: new Map(Object.entries(files)) });
}

function exportsOf(path: string, source: string): string[] {
  return extractDependencies({ paths: new Set([path]), sources: new Map([[path, source]]) }).exports.get(path) ?? [];
}

describe('JavaScript and TypeScript imports', () => {
  it('finds every form of static import', () => {
    const names = 'abcdefghijk'.split('');
    const source = `
      import './a.js'
      import b from "./b.js";
      import * as c from './c.js'
      import d, { type D, x as y } from './d.js';
      import type { E } from './e.js'
      export { f } from './f.js'
      export * from './g.js'; export * as h from './h.js'
      const i = require('./i.js')
      const j = async () => { await import('./j.js') }
      import k = require('./k.js')
    `;
    const files = Object.fromEntries(names.map((name) => [`${name}.js`, '']));
    expect(edgesOf({ ...files, 'main.ts': source })).toEqual(names.map((name) => `main.ts > ${name}.js`));
  });

  it('reads imports that span lines and hold comments', () => {
    const source = 'import {\n  one, // from "./b"\n  two, /* } from "./c" */\n} from\n  "./a"';
    expect(edgesOf({ 'a.ts': '', 'b.ts': '', 'c.ts': '', 'main.ts': source })).toEqual(['main.ts > a.ts']);
  });

  it.each([
    '// import "./a"',
    '/* require("./a") */',
    'const s = "import x from \'./a\'"',
    'const t = `\nimport x from "./a"\n${1}\nimport "./a"\n`',
    'const r = /require("./a")/',
    'const u = "\\"; require(\'./a\')"',
    'obj.require("./a"); obj.import("./a")',
    'require("./a" + name); import(`./${name}`); require(name)',
  ])('ignores what only looks like an import: %j', (source) => {
    expect(edgesOf({ 'a.ts': '', 'main.ts': source })).toEqual([]);
  });

  it.each([
    'const quote = /["\'`]/g',
    'const half = total / 2; const q = "/"',
    'const nested = `a ${`b ${{ c: 1 }.c}`} d`',
    'const el = <p title="x">Don\'t panic</p>',
    'const link = <b>https://example.com/</b>',
  ])('keeps its place after %j', (line) => {
    expect(edgesOf({ 'a.ts': '', 'main.tsx': `${line}\nimport "./a"` })).toEqual(['main.tsx > a.ts']);
  });

  it('reads the first import after a byte order mark', () => {
    expect(edgesOf({ 'a.ts': '', 'main.ts': '\ufeffimport "./a"' })).toEqual(['main.ts > a.ts']);
    expect(edgesOf({ 'a.py': '', 'main.py': '\ufeffimport a' })).toEqual(['main.py > a.py']);
    expect(exportsOf('x.py', '\ufeffname = 1')).toEqual(['name']);
  });

  it('finds imports inside template substitutions', () => {
    expect(edgesOf({ 'a.js': '', 'main.js': 'const x = `${require("./a")}`' })).toEqual(['main.js > a.js']);
  });

  it('resolves extensions, index files and compiled extensions', () => {
    const files = { 'src/util.ts': '', 'src/view.tsx': '', 'src/lib/index.ts': '', 'src/worker.mts': '', 'index.js': '', 'data.json': '{}' };
    const source = 'import "./util.js"; import "./view"; import "./lib"; import "./worker.mjs"; import ".."; import "../data.json"; import "./view.jsx?raw"';
    expect(edgesOf({ ...files, 'src/main.ts': source })).toEqual([
      'src/main.ts > data.json', 'src/main.ts > index.js', 'src/main.ts > src/lib/index.ts',
      'src/main.ts > src/util.ts', 'src/main.ts > src/view.tsx', 'src/main.ts > src/worker.mts',
    ]);
  });

  it('prefers a file over a folder, and the folder when the path ends in a slash', () => {
    const files = { 'lib.ts': '', 'lib/index.ts': '' };
    expect(edgesOf({ ...files, 'main.ts': 'import "./lib"' })).toEqual(['main.ts > lib.ts']);
    expect(edgesOf({ ...files, 'main.ts': 'import "./lib/"' })).toEqual(['main.ts > lib/index.ts']);
  });

  it('never resolves outside the repository, to itself, or to a package that is not here', () => {
    const source = 'import "../../etc/passwd"; import "./main"; import "react"; import "node:fs"; import "https://x.test/a.ts"; import "/a"';
    expect(edgesOf({ 'a.ts': '', 'etc/passwd': '', 'main.ts': source })).toEqual([]);
  });

  it('follows paths and baseUrl from a commented tsconfig', () => {
    const tsconfig = `{
      // aliases
      "compilerOptions": { "baseUrl": "./src", "paths": { "@/*": ["*"], "@/special/*": ["deep/*"], "config": ["../settings.ts"], }, },
    }`;
    const files = { 'tsconfig.json': tsconfig, 'settings.ts': '', 'src/a.ts': '', 'src/deep/b.ts': '', 'src/utils/c.ts': '' };
    expect(edgesOf({ ...files, 'src/main.ts': 'import "@/a"; import "@/special/b"; import "config"; import "utils/c"' })).toEqual([
      'src/main.ts > settings.ts', 'src/main.ts > src/a.ts', 'src/main.ts > src/deep/b.ts', 'src/main.ts > src/utils/c.ts',
    ]);
  });

  it('survives a malformed tsconfig and package.json', () => {
    expect(edgesOf({ 'tsconfig.json': '{ "compilerOptions": ', 'package.json': '[', 'a.ts': '', 'main.ts': 'import "./a"' })).toEqual(['main.ts > a.ts']);
  });

  it('links monorepo packages to their source rather than their build output', () => {
    const files = {
      'packages/core/package.json': '{"name":"@acme/core","exports":{".":{"import":"./dist/main.js"},"./extra":"./dist/extra.js"}}',
      'packages/core/src/main.ts': '', 'packages/core/src/extra.ts': '', 'packages/core/src/deep/x.ts': '',
      'packages/plain/package.json': '{"name":"plain","main":"lib/start.js"}', 'packages/plain/lib/start.js': '',
    };
    const source = 'import "@acme/core"; import "@acme/core/extra"; import "@acme/core/deep/x"; import "plain"';
    expect(edgesOf({ ...files, 'packages/app/main.ts': source })).toEqual([
      'packages/app/main.ts > packages/core/src/deep/x.ts', 'packages/app/main.ts > packages/core/src/extra.ts',
      'packages/app/main.ts > packages/core/src/main.ts', 'packages/app/main.ts > packages/plain/lib/start.js',
    ]);
  });

  it('does not mistake a test fixture or a duplicated name for a workspace package', () => {
    const fixture = { 'test/fixtures/react/package.json': '{"name":"react"}', 'test/fixtures/react/index.js': '' };
    expect(edgesOf({ ...fixture, 'main.ts': 'import "react"' })).toEqual([]);
    const twice = { 'a/package.json': '{"name":"x"}', 'a/index.js': '', 'b/package.json': '{"name":"x"}', 'b/index.js': '' };
    expect(edgesOf({ ...twice, 'main.ts': 'import "x"' })).toEqual([]);
  });
});

describe('JavaScript and TypeScript exports', () => {
  it('names ES module exports', () => {
    const source = `
      export const a = 1; export let { b, c: d, e = 2 } = f({ no: 1 })
      export async function g() {} export function* h() {}
      export abstract class I { export = 1 }
      export type J = string; export interface K {}; export const enum L { x }
      export { m, n as o, type P } from './x'; export * as q from './y'; export default class R {}
      function hidden() {} // export const nope = 1
    `;
    expect(exportsOf('x.ts', source)).toEqual(['a', 'b', 'd', 'e', 'g', 'h', 'I', 'J', 'K', 'L', 'm', 'o', 'P', 'q', 'default']);
  });

  it.each<[string, string[]]>([
    ['export const a = 1, b = 2', ['a', 'b']],
    ['export let a, b = f(no, no2), { c } = d,\n  e: string = ""\nno3, no4 = 5', ['a', 'b', 'c', 'e']],
    ['export const a: Map<string, no> = new Map<string, no>(), b = <T, no = T>(x: T, no2 = 1) => x, c = 3;no3, no4 = 1', ['a', 'b', 'c']],
    ['export const a = ";", b = [1, no = 2], c = { no: 1, no2: 2 }\nexport const d = 1', ['a', 'b', 'c', 'd']],
  ])('names every variable in %j', (source, names) => {
    expect(exportsOf('x.ts', source)).toEqual(names);
  });

  it('marks a file that re-exports everything from another, even past the cap on names', () => {
    const many = Array.from({ length: 60 }, (_, index) => `export const v${index} = 1`).join('\n');
    expect(exportsOf('x.ts', 'export const a = 1\nexport * from "./b"')).toEqual(['*', 'a']);
    expect(exportsOf('x.ts', `${many}\nexport * from "./b"`)).toContain('*');
    expect(exportsOf('x.ts', 'export * as b from "./b"')).toEqual(['b']);
  });

  it('names CommonJS exports', () => {
    expect(exportsOf('x.js', 'exports.a = 1\nmodule.exports.b = 2\nif (x) { exports.no = 1 }')).toEqual(['a', 'b']);
    expect(exportsOf('x.js', 'exports = module.exports = createApp;\nother.exports.no = 1')).toEqual(['createApp']);
    expect(exportsOf('x.js', 'module.exports = { a, b: call(no, no2, no3), c() { return { no } } }')).toEqual(['a', 'b', 'c']);
    expect(exportsOf('x.js', "module.exports = require('./lib')")).toEqual([]);
  });

  it('keeps at most 40 names', () => {
    expect(exportsOf('x.ts', Array.from({ length: 60 }, (_, index) => `export const v${index} = 1`).join('\n'))).toHaveLength(40);
  });
});

describe('Python', () => {
  const library = { 'src/pkg/__init__.py': '', 'src/pkg/app.py': '', 'src/pkg/json/__init__.py': '', 'src/pkg/json/tag.py': '', 'src/pkg/logging.py': '' };

  it('resolves absolute imports through a src layout', () => {
    const source = 'import pkg\nimport pkg.app as app, os\nfrom pkg.json import tag, dumps';
    expect(edgesOf({ ...library, 'tests/test_app.py': source })).toEqual([
      'tests/test_app.py > src/pkg/__init__.py', 'tests/test_app.py > src/pkg/app.py',
      'tests/test_app.py > src/pkg/json/__init__.py', 'tests/test_app.py > src/pkg/json/tag.py',
    ]);
  });

  it('resolves relative imports, in parentheses and across continued lines', () => {
    const source = 'from . import app\nfrom .json import (\n  tag,  # comment\n)\nfrom .. \\\n  import nothing\nif True:\n    from .logging import *';
    expect(edgesOf({ ...library, 'src/pkg/main.py': source })).toEqual([
      'src/pkg/main.py > src/pkg/app.py', 'src/pkg/main.py > src/pkg/json/tag.py', 'src/pkg/main.py > src/pkg/logging.py',
    ]);
  });

  it('treats an absolute import inside a package as absolute, and lets scripts see their siblings', () => {
    expect(edgesOf({ ...library, 'src/pkg/main.py': 'import logging\nimport json' })).toEqual([]);
    expect(edgesOf({ 'tools/helper.py': '', 'tools/run.py': 'import helper' })).toEqual(['tools/run.py > tools/helper.py']);
  });

  it('ignores imports in strings and comments, and relative imports that leave the repository', () => {
    const source = '"""\nimport pkg.app\n"""\n# import pkg.app\ns = \'import pkg.app\'\nx = rb"\\"; import pkg.app"\nfrom ....pkg import app';
    expect(edgesOf({ ...library, 'main.py': source })).toEqual([]);
  });

  it('names public definitions, or whatever __all__ lists', () => {
    const source = 'import os\nfrom .app import Flask as Flask, x\nVERSION: str = "1"\nname = 1\n_private = 2\nclass A:\n    inner = 1\nasync def b(): pass\ndef _c(): pass\nif name == 1: pass';
    expect(exportsOf('x.py', source)).toEqual(['Flask', 'VERSION', 'name', 'A', 'b']);
    expect(exportsOf('x.py', `${source}\n__all__ = [\n  "A",\n  'b',\n]\ndef later(): pass`)).toEqual(['A', 'b']);
  });
});

describe('hostile input', () => {
  it.each([
    '/*', "\\'", "'\n", '`', '`${', 'import ', 'import {', 'export {', '(\\/', '{', 'module.exports = {', 'export type ',
    "\\'\\\n", 'export const a = (\n', 'export const a = <', 'export let {,', '}export const a=', 'export * from ',
    'require("', 'import * as ', "'''a", 'from .', 'from a import (', 'a.', '\\',
  ])('reads a file full of %j in linear time', (unit) => {
    const source = unit.repeat(Math.floor(300_000 / unit.length));
    const start = performance.now();
    edgesOf({ 'a.ts': source, 'a.py': source });
    // Quadratic behaviour on this much input takes minutes; the margin is for slow machines.
    expect(performance.now() - start).toBeLessThan(3000);
  });

  it('reads a Python import with a huge module path and as many names in linear time', () => {
    const start = performance.now();
    expect(edgesOf({ 'a.py': '', 'main.py': `from ${'a.'.repeat(50_000)}a import ${'b,'.repeat(50_000)}b\nimport a` })).toEqual(['main.py > a.py']);
    expect(performance.now() - start).toBeLessThan(3000);
  });

  it('gives up on a repository that needs too much work, and says which files it left out', { timeout: 30_000 }, () => {
    const paths = Object.fromEntries(Array.from({ length: 200 }, (_, index) => [
      `x${'y'.repeat(index)}*`, Array.from({ length: 10 }, (_unused, target) => `t${target}/*`),
    ]));
    const imports = (file: number): string => Array.from({ length: 1000 }, (_, index) => `import "x${file}_${index}"`).join('\n');
    const files = Object.fromEntries(Array.from({ length: 400 }, (_, index) => [`f${String(index).padStart(3, '0')}.ts`, `import "./target"\n${imports(index)}`]));
    const { edges, skipped } = resultOf({ ...files, 'target.ts': '', 'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths } }) });
    expect(edges.length).toBeGreaterThan(0);
    expect(skipped.size).toBeGreaterThan(0);
    // Every script is either fully resolved or reported, never half done.
    expect(edges.length + skipped.size).toBe(401);
    expect(edges.some(({ from }) => skipped.has(from))).toBe(false);
  });

  it('is not confused by prototype property names', () => {
    const manifest = '{"name":"x","exports":{"__proto__":"./a.js"}}';
    expect(edgesOf({ 'package.json': manifest, 'main.ts': 'import "constructor"; import "x/toString"; import "__proto__"' })).toEqual([]);
  });
});
