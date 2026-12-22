import { hasReadableImports, isTest } from './files.ts';
import type { DependencyGraph } from './graph.ts';
import { EXPORT_ALL } from './lang/javascript.ts';
import { formatBytes, joinList, plural } from './text.ts';
import type { CitySnapshot, Fact, FileExplanation, FileNode } from './types.ts';

const NAMED_EXPORTS = 3;
const MAX_LISTED_EXPORTS = 40;

function describeExports(names: readonly string[], isCapped: boolean): string {
  const readable = names.map((name) => (name === 'default' ? 'a default export' : name));
  if (readable.length <= NAMED_EXPORTS) return joinList(readable);
  const rest = readable.length - NAMED_EXPORTS;
  return joinList([...readable.slice(0, NAMED_EXPORTS), isCapped ? `at least ${rest} more names` : plural(rest, 'more name')]);
}

function withArticle(language: string): string {
  // Judged by sound: "an HTML file", "an R file", "a YAML file".
  return /^(?:[AEIO]|HTML|XML|R$|F#)/.test(language) ? `an ${language}` : `a ${language}`;
}

function summarise(file: FileNode, importers: number, imports: number): string {
  if (hasReadableImports(file.path) && file.lines === null) {
    return importers > 0
      ? `${file.path} was not read, but it is imported by ${plural(importers, 'file')}.`
      : `${file.path} was not read, so its imports and exports are unknown.`;
  }
  const names = file.exports.filter((name) => name !== EXPORT_ALL);
  const clauses: string[] = [];
  // The list is capped when the city is built, so a full one is a minimum rather than a total.
  if (names.length === 1 && names[0] === 'default') clauses.push('has a default export');
  else if (names.length > 0) clauses.push(`exports ${describeExports(names, file.exports.length >= MAX_LISTED_EXPORTS)}`);
  if (names.length < file.exports.length) clauses.push('re-exports other modules with export *');
  if (importers > 0) clauses.push(`is imported by ${plural(importers, 'file')}`);
  else if (imports > 0) clauses.push(`imports ${plural(imports, 'file')} from this repository`);
  if (clauses.length === 0) {
    const kind = file.language === 'Other' ? 'a file' : `${withArticle(file.language)} file`;
    return `${file.path} is ${kind} of ${formatBytes(file.size)}.`;
  }
  // "exports A and B, and is imported by": the comma keeps the two lists apart.
  const separator = names.length > 1 || clauses.length > 2 ? ', and ' : ' and ';
  return `${file.path} ${[clauses.slice(0, -1).join(', '), clauses.at(-1)].filter(Boolean).join(separator)}.`;
}

/** The sentence plus what it leaves out. Nothing is said twice. */
export function explainFile(city: CitySnapshot, graph: DependencyGraph, path: string): FileExplanation | null {
  const file = city.files.find((candidate) => candidate.path === path);
  if (!file) return null;
  const imports = [...graph.importsOf(path)];
  const importedBy = [...graph.importedBy(path)];
  const dependents = graph.dependents([path]);
  const { commitsSampled, sourceFiles, sourceFilesAnalysed } = city.coverage;

  const summary = summarise(file, importedBy.length, imports.length);
  const facts: Fact[] = [];
  if (file.lines !== null) {
    const size = summary.endsWith(`of ${formatBytes(file.size)}.`) ? '' : `, ${formatBytes(file.size)}`;
    facts.push({ text: `${plural(file.lines, 'line')}${size}.`, evidence: [path] });
  }
  if (importedBy.length === 0 && hasReadableImports(path)) {
    const scope = sourceFilesAnalysed < sourceFiles ? `None of the ${plural(sourceFilesAnalysed, 'file')} read imports it.` : 'No file here imports it.';
    facts.push({ text: scope, evidence: [path] });
  }
  if (dependents.length > importedBy.length) {
    facts.push({
      text: `${plural(dependents.length, 'file')} depend on it once indirect imports are counted.`,
      evidence: dependents.map((dependent) => dependent.path),
    });
  }
  if (imports.length > 0 && importedBy.length > 0) {
    facts.push({ text: `Imports ${plural(imports.length, 'file')} from this repository.`, evidence: imports });
  }
  const tests = isTest(path) ? [] : importedBy.filter(isTest);
  if (tests.length > 0) {
    facts.push({ text: `${plural(tests.length, 'test file')} ${tests.length === 1 ? 'imports' : 'import'} it directly.`, evidence: tests });
  }
  if (commitsSampled > 0) {
    facts.push({
      text: file.changes > 0
        ? `Changed in ${file.changes.toLocaleString('en-US')} of the last ${plural(commitsSampled, 'sampled commit')}.`
        : `Not changed in the last ${plural(commitsSampled, 'sampled commit')}.`,
      evidence: [path],
    });
  }
  return { path, summary, facts, imports, importedBy, reach: dependents.length };
}
