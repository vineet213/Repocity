/**
 * Measures the bundled cities and checks import reading against other parsers, then writes docs/BENCHMARKS.md.
 * Usage: npx tsx scripts/benchmark.ts <folder of clones>
 * The folder holds one full-history clone per bundled city, named like its snapshot: expressjs-express, honojs-hono.
 * Needs python3. Repository code is parsed, never run.
 */
import { execFile, type ChildProcess } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual, promisify } from 'node:util';
import ts from 'typescript';
import { assembleCity, type CityInput } from '../src/core/assemble.ts';
import { isPython, isScript } from '../src/core/files.ts';
import { createGraph } from '../src/core/graph.ts';
import { isObject, parseJson } from '../src/core/json.ts';
import { readScript } from '../src/core/lang/javascript.ts';
import { readPython } from '../src/core/lang/python.ts';
import { layoutCity } from '../src/core/layout.ts';
import { parseSnapshot } from '../src/core/snapshot.ts';
import type { CitySnapshot } from '../src/core/types.ts';
import { readClone } from './clone.ts';

const RUNS = 5;
const SNAPSHOTS = 'public/snapshots';
const run = promisify(execFile);

/** Prints, for each file, its imports as [level, module, names], or null when Python cannot parse the file. */
const PYTHON_PARSER = `
import ast, json, sys, warnings
warnings.simplefilter("ignore")
def read(source):
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError):
        return None
    found = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            found += [[0, alias.name, None] for alias in node.names]
        elif isinstance(node, ast.ImportFrom):
            found.append([node.level, node.module or "", [alias.name for alias in node.names]])
    return found
json.dump({path: read(source) for path, source in json.load(sys.stdin).items()}, sys.stdout)
`;

interface Agreement { files: number; unparsable: string[]; expected: number; matched: number; extra: number; mismatches: string[] }
interface Timing { median: number; slowest: number }
interface Result {
  repository: string; commit: string; files: number; sourceFiles: number; sourceFilesRead: number; imports: number;
  load: Timing; analysis: Timing; agreement: Agreement;
}

function importsByTypeScript(path: string, source: string): Set<string> {
  const kind = /x$/i.test(path) ? ts.ScriptKind.TSX : undefined;
  const root = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, false, kind);
  const found = new Set<string>();
  const add = (node: ts.Node | undefined): void => {
    if (node && ts.isStringLiteralLike(node) && node.text !== '') found.add(node.text);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier);
    else if (ts.isExternalModuleReference(node)) add(node.expression);
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) add(node.argument.literal);
    else if (ts.isCallExpression(node)) {
      const { expression } = node;
      if (expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(expression) && expression.text === 'require')) add(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

function pythonKey(level: number, module: string, names: readonly string[] | null): string {
  return `${'.'.repeat(level)}${module}${names === null ? '' : ` import ${[...names].sort().join(', ')}`}`;
}

async function importsByPython(sources: ReadonlyMap<string, string>): Promise<Map<string, Set<string> | null>> {
  const running = run('python3', ['-I', '-c', PYTHON_PARSER], { maxBuffer: 256 * 1024 * 1024 });
  (running as { child: ChildProcess }).child.stdin?.end(JSON.stringify(Object.fromEntries(sources)));
  const answer = parseJson((await running).stdout);
  if (!isObject(answer)) throw new Error('python3 did not answer with JSON.');
  return new Map(Object.entries(answer).map(([path, imports]) => [
    path,
    imports === null ? null : new Set((imports as [number, string, string[] | null][]).map((statement) => pythonKey(...statement))),
  ]));
}

async function compareParsers(sources: ReadonlyMap<string, string>): Promise<Agreement> {
  const python = await importsByPython(new Map([...sources].filter(([path]) => isPython(path))));
  const agreement: Agreement = { files: 0, unparsable: [], expected: 0, matched: 0, extra: 0, mismatches: [] };
  for (const [path, source] of sources) {
    if (!isScript(path) && !isPython(path)) continue;
    const expected = isPython(path) ? python.get(path) : importsByTypeScript(path, source);
    if (!expected) {
      agreement.unparsable.push(path);
      continue;
    }
    const found = new Set(isPython(path)
      ? readPython(source).imports.map(({ level, module, names }) => pythonKey(level, module.join('.'), names))
      : readScript(source).specifiers);
    const missed = [...expected].filter((item) => !found.has(item));
    const extra = [...found].filter((item) => !expected.has(item));
    agreement.files += 1;
    agreement.expected += expected.size;
    agreement.matched += expected.size - missed.length;
    agreement.extra += extra.length;
    agreement.mismatches.push(...missed.map((item) => `${path}: missed ${item}`), ...extra.map((item) => `${path}: extra ${item}`));
  }
  return agreement;
}

function measure(work: () => unknown): Timing {
  const times = Array.from({ length: RUNS }, () => {
    const start = performance.now();
    work();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  return { median: times[Math.floor(RUNS / 2)] ?? NaN, slowest: times.at(-1) ?? NaN };
}

function openSnapshot(text: string): CitySnapshot {
  const city = parseSnapshot(JSON.parse(text));
  createGraph(city.edges);
  layoutCity(city.files);
  return city;
}

async function benchmark(clones: string, file: string): Promise<Result> {
  const text = await readFile(join(SNAPSHOTS, file), 'utf8');
  const { meta, files, edges, coverage } = parseSnapshot(JSON.parse(text));
  const input: CityInput = await readClone(join(clones, file.replace(/\.json$/, '')), meta, meta.commitSha);
  const rebuilt = assembleCity(input);
  if (!isDeepStrictEqual({ files: rebuilt.files, edges: rebuilt.edges }, { files, edges })) {
    throw new Error(`${file} differs from what the scripts build now. Run the snapshot script again first.`);
  }
  return {
    repository: `${meta.owner}/${meta.name}`,
    commit: meta.commitSha.slice(0, 7),
    files: files.length,
    sourceFiles: coverage.sourceFiles,
    sourceFilesRead: coverage.sourceFilesAnalysed,
    imports: edges.length,
    load: measure(() => openSnapshot(text)),
    analysis: measure(() => assembleCity(input)),
    agreement: await compareParsers(input.sources),
  };
}

const count = (value: number): string => value.toLocaleString('en-US');
const timing = ({ median, slowest }: Timing): string => `${median.toFixed(1)} ms (${slowest.toFixed(1)})`;
const row = (cells: readonly string[]): string => `| ${cells.join(' | ')} |`;

function listProblems(title: string, items: readonly string[]): string {
  return items.length === 0 ? '' : `\n${title}\n\n${items.map((item) => `- \`${item}\``).join('\n')}\n`;
}

async function render(results: readonly Result[]): Promise<string> {
  const python = (await run('python3', ['--version'])).stdout.trim();
  const processor = cpus()[0]?.model.trim() ?? 'unknown processor';
  return `# Benchmarks

Written by \`scripts/benchmark.ts\` on ${new Date().toISOString().slice(0, 10)}, with Node ${process.version} on ${processor}, ${cpus().length} cores.

${row(['Repository', 'Commit', 'Files', 'Source files read', 'Import edges', 'Open a snapshot', 'Analyse the sources'])}
${row(['---', '---', '---:', '---:', '---:', '---:', '---:'])}
${results.map((result) => row([
    result.repository, `\`${result.commit}\``, count(result.files), `${count(result.sourceFilesRead)} of ${count(result.sourceFiles)}`,
    count(result.imports), timing(result.load), timing(result.analysis),
  ])).join('\n')}

Times are the median of ${RUNS} runs, with the slowest in brackets.

- **Source files** are JavaScript, TypeScript and Python files, the languages whose imports RepoCity reads.
- **Import edges** are pairs of files in the repository where one imports the other. Imports of outside packages are not counted.
- **Open a snapshot** parses and validates the JSON, builds the import graph and lays out the city. It leaves out the download and the drawing.
- **Analyse the sources** reads imports and exports from text already in memory and resolves them to files. It leaves out git and the network.

## Imports compared with other parsers

${row(['Repository', 'Files compared', 'Imports found by the other parser', 'Also found by RepoCity', 'Found only by RepoCity'])}
${row(['---', '---:', '---:', '---:', '---:'])}
${results.map(({ repository, agreement }) => row([
    repository, count(agreement.files), count(agreement.expected), count(agreement.matched), count(agreement.extra),
  ])).join('\n')}

The other parser is TypeScript ${ts.version} for JavaScript and TypeScript, and the \`ast\` module of ${python} for Python.
In JavaScript and TypeScript an import is a distinct module name in a file, whichever syntax loads it. In Python it is a distinct statement, with its names.
Empty files are not compared.
${listProblems('Differences:', results.flatMap(({ repository, agreement }) => agreement.mismatches.map((item) => `${repository} ${item}`)))}${
  listProblems('Left out because the other parser rejects the file:', results.flatMap(({ repository, agreement }) => agreement.unparsable.map((item) => `${repository} ${item}`)))}
## Limits

- The comparison covers reading import statements. It does not check which file each import was resolved to.
- Imports whose module name is computed at run time are not read by either side.
- The runs share one process, so later ones are faster than a first visit. The slowest run is closer to that.
- These are ${results.length} well-kept repositories, not a random sample. The site reads at most 400 source files of a repository it loads live, so large ones are covered only in part.

## Run it again

Clone each repository with its full history into one folder, named like its file in \`${SNAPSHOTS}\`, then:

\`\`\`sh
npx tsx scripts/benchmark.ts <folder of clones>
\`\`\`
`;
}

async function main([clones]: string[]): Promise<void> {
  if (!clones) throw new Error('Usage: npx tsx scripts/benchmark.ts <folder of clones>');
  const index = parseJson(await readFile(join(SNAPSHOTS, 'index.json'), 'utf8'));
  if (!Array.isArray(index)) throw new Error(`${SNAPSHOTS}/index.json does not contain a list.`);
  const results: Result[] = [];
  for (const entry of index as { file: string }[]) results.push(await benchmark(resolve(clones), entry.file));
  const report = await render(results);
  await writeFile('docs/BENCHMARKS.md', report);
  console.log(report);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
