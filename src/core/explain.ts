import { hasReadableImports, isTest } from './files.ts';
import type { DependencyGraph } from './graph.ts';
import { formatBytes, joinList, plural } from './text.ts';
import type { CitySnapshot, Fact, FileExplanation, FileNode } from './types.ts';

const NAMED_EXPORTS = 3;

function describeExports(names: readonly string[]): string {
  const readable = names.map((name) => (name === 'default' ? 'a default export' : name));
  if (readable.length <= NAMED_EXPORTS) return joinList(readable);
  // The list is capped when the city is built, so a long one is a minimum rather than a total.
  const rest = readable.length - NAMED_EXPORTS;
  return joinList([...readable.slice(0, NAMED_EXPORTS), names.length >= 40 ? `at least ${rest} more names` : plural(rest, 'more name')]);
}

function summarise(file: FileNode, importers: number, imports: number): string {
  if (hasReadableImports(file.path) && file.lines === null) {
    return importers > 0
      ? `${file.path} was not read, but it is imported by ${plural(importers, 'file')}.`
      : `${file.path} was not read, so its imports and exports are unknown.`;
  }
  const usedBy = `is imported by ${plural(importers, 'file')}`;
  if (file.exports.length > 0) {
    const exported = `${file.path} exports ${describeExports(file.exports)}`;
    // The comma keeps "A, B and C, and is imported by" readable.
    const and = file.exports.length > 1 ? ', and' : ' and';
    if (importers > 0) return `${exported}${and} ${usedBy}.`;
    return imports > 0 ? `${exported}${and} imports ${plural(imports, 'file')} from this repository.` : `${exported}.`;
  }
  if (importers > 0) return `${file.path} ${usedBy}.`;
  if (imports > 0) return `${file.path} imports ${plural(imports, 'file')} from this repository.`;
  const kind = file.language === 'Other' ? '' : `${file.language} `;
  return `${file.path} is a ${kind}file of ${formatBytes(file.size)}.`;
}

export function explainFile(city: CitySnapshot, graph: DependencyGraph, path: string): FileExplanation | null {
  const file = city.files.find((candidate) => candidate.path === path);
  if (!file) return null;
  const imports = [...graph.importsOf(path)];
  const importedBy = [...graph.importedBy(path)];
  const dependents = graph.dependents([path]);
  const { commitsSampled, sourceFiles, sourceFilesAnalysed } = city.coverage;

  const facts: Fact[] = [];
  if (file.lines !== null) {
    facts.push({ text: `${plural(file.lines, 'line')}, ${formatBytes(file.size)}.`, evidence: [path] });
  }
  if (importedBy.length > 0) {
    facts.push({ text: `Imported directly by ${plural(importedBy.length, 'file')}.`, evidence: importedBy });
  } else if (hasReadableImports(path)) {
    const scope = sourceFilesAnalysed < sourceFiles ? `None of the ${plural(sourceFilesAnalysed, 'file')} read imports it.` : 'No file here imports it.';
    facts.push({ text: scope, evidence: [path] });
  }
  if (dependents.length > importedBy.length) {
    facts.push({
      text: `${plural(dependents.length, 'file')} depend on it once indirect imports are counted.`,
      evidence: dependents.map((dependent) => dependent.path),
    });
  }
  if (imports.length > 0) {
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
  return { path, summary: summarise(file, importedBy.length, imports.length), facts, imports, importedBy, reach: dependents.length };
}
