import type { DependencyGraph } from '../graph.ts';
import { compareText, plural } from '../text.ts';
import type { PrReport, PrSignal, PullFile, PullRequest, SignalId, SignalLevel } from '../types.ts';
import { isLockfile, isManifest, lockfilesWithoutManifest } from './dependencies.ts';
import { assessDescription } from './description.ts';
import { hasInlineTests, isBuildOutput, kindOf, type FileKind } from './paths.ts';
import { areasInGraph, groupByArea, unrelatedGroups } from './scope.ts';
import { findSensitive } from './sensitive.ts';

/** At or below this, a change is easier to read than a description of it. */
const SMALL_CHANGE_LINES = 10;
const UNTESTED_WARN_LINES = 100;
const LARGE_CHANGE_LINES = 400;
const VERY_LARGE_CHANGE_LINES = 1000;
/** Areas with fewer changed lines are treated as incidental edits. */
const MIN_AREA_LINES = 10;
const UNRELATED_AREAS_NOTE = 3;
const UNRELATED_AREAS_WARN = 5;
/** Without dependency data, more areas are needed before saying anything. */
const UNLINKED_AREAS_NOTE = 5;
/** Many files with a few lines each is a codemod or rename, not a mix of topics. */
const MECHANICAL_MIN_FILES = 10;
const MECHANICAL_MEDIAN_LINES = 6;
const MAX_EVIDENCE = 10;

interface ChangedFile extends PullFile { kind: FileKind; lines: number }

interface Change {
  pr: PullRequest;
  graph: DependencyGraph | null;
  files: ChangedFile[];
  /** Files a reviewer has to read: not derived and not simply deleted. */
  reviewable: ChangedFile[];
  reviewableLines: number;
  isSmall: boolean;
  isRevert: boolean;
  /** Only manifests, lockfiles and docs, as in a dependency update. */
  isDependencyUpdate: boolean;
}

const byPath = (a: { path: string }, b: { path: string }): number => compareText(a.path, b.path);
const pathsOf = (files: readonly { path: string }[]): string[] => files.map(({ path }) => path);
/** Every path a file is known by. The graph describes the base branch, where a renamed file still has its old path. */
const knownPaths = ({ path, status, previousPath }: PullFile): string[] =>
  status === 'renamed' && previousPath !== undefined ? [path, previousPath] : [path];
const totalLines = (files: readonly ChangedFile[]): number => files.reduce((sum, file) => sum + file.lines, 0);
const largestFirst = (files: readonly ChangedFile[]): ChangedFile[] =>
  [...files].sort((a, b) => b.lines - a.lines || byPath(a, b));

function signal(id: SignalId, level: SignalLevel, title: string, detail: string, evidence: readonly string[] = []): PrSignal {
  return { id, level, title, detail, evidence: evidence.slice(0, MAX_EVIDENCE) };
}

function describeChange(pr: PullRequest, graph: DependencyGraph | null): Change {
  const files = pr.files
    .map((file) => ({ ...file, kind: kindOf(file.path), lines: file.additions + file.deletions }))
    .sort(byPath);
  const reviewable = files.filter((file) => file.kind !== 'derived' && file.status !== 'removed');
  const reviewableLines = totalLines(reviewable);
  const isDependencyFile = (path: string): boolean => isManifest(path) || isLockfile(path);
  return {
    pr, graph, files, reviewable, reviewableLines,
    isSmall: reviewableLines <= SMALL_CHANGE_LINES && !pr.filesTruncated,
    isRevert: /^revert\b/i.test(pr.title.trim()),
    isDependencyUpdate:
      files.some(({ path }) => isDependencyFile(path)) &&
      files.every(({ path, kind }) => kind === 'docs' || isDependencyFile(path)),
  };
}

function descriptionSignal({ pr, files, isSmall, isRevert, isDependencyUpdate, reviewable }: Change): PrSignal {
  const state = assessDescription(pr.body);
  const evidence = pathsOf(largestFirst(files));
  if (state === 'explained') {
    return signal('description', 'ok', 'Description gives context', 'The description explains the change or links to more context.', evidence);
  }
  const exemption =
    pr.draft ? 'This is a draft, so the description can still be filled in.'
    : isRevert ? 'This is a revert, so the original change carries the context.'
    : isDependencyUpdate ? 'Only dependency files and docs changed, so the diff speaks for itself.'
    : isSmall ? 'The change is small enough to read without one.'
    : null;
  if (exemption) return signal('description', 'ok', 'Description not needed yet', exemption, evidence);

  if (state === 'no-reason') {
    return signal('description', 'note', 'Description may not say why',
      'It says what changed, but no reason or linked issue was found. One sentence on the reason helps reviewers.', evidence);
  }
  const level = reviewable.every(({ kind }) => kind === 'docs') ? 'note' : 'warn';
  return state === 'empty'
    ? signal('description', level, 'Description is empty', 'A sentence on what changed and why would help reviewers.', evidence)
    : signal('description', level, 'Description is only a template',
      'It has headings, prompts or a checklist, but no text about this change.', evidence);
}

function testsSignal({ pr, graph, files, reviewable, isRevert }: Change): PrSignal {
  const source = largestFirst(reviewable.filter(({ kind }) => kind === 'source'));
  if (source.length === 0) {
    return signal('tests', 'ok', 'No tests expected', 'No application source was added or edited.', pathsOf(files));
  }
  const tests = files.filter(({ kind }) => kind === 'test');
  const updatedTests = tests.filter(({ status }) => status !== 'removed');
  if (updatedTests.length > 0) {
    return signal('tests', 'ok', 'Tests changed with the source',
      `${plural(updatedTests.length, 'test file')} changed alongside ${plural(source.length, 'source file')}.`, pathsOf(updatedTests));
  }

  const judged = source.filter(({ path }) => !hasInlineTests(path));
  const lines = totalLines(judged);
  const exemption =
    judged.length === 0 ? 'Tests in this language usually live inside source files, so file paths cannot show whether they changed.'
    : pr.filesTruncated ? 'GitHub did not list every changed file, so tests may have changed without showing here.'
    : pr.draft ? 'No test file changed yet. This is a draft, so tests may still follow.'
    : isRevert ? 'This is a revert, so no new tests are expected.'
    : lines <= SMALL_CHANGE_LINES ? `Only ${plural(lines, 'source line')} changed, so new tests may not be needed.`
    : null;
  if (exemption) return signal('tests', 'ok', 'Tests not checked', exemption, pathsOf(source));

  const evidence = pathsOf(judged);
  const summary = `${plural(lines, 'line')} changed in ${plural(judged.length, 'source file')}, with no test file added or updated.`;
  if (tests.length > 0) {
    return signal('tests', 'warn', 'Tests were removed, none updated',
      `${summary} ${plural(tests.length, 'test file was', 'test files were')} deleted.`, [...pathsOf(tests), ...evidence]);
  }
  const existing = graph?.dependents(judged.flatMap(knownPaths)).filter(({ path }) => kindOf(path) === 'test') ?? [];
  if (existing.length > 0) {
    return signal('tests', 'note', 'No tests changed',
      `${summary} ${plural(existing.length, 'existing test file depends', 'existing test files depend')} on this code; check that the new behaviour is covered.`,
      [...evidence.slice(0, MAX_EVIDENCE / 2), ...pathsOf(existing)]);
  }
  return signal('tests', lines >= UNTESTED_WARN_LINES ? 'warn' : 'note', 'No tests changed', summary, evidence);
}

function isMechanical(files: readonly ChangedFile[]): boolean {
  const median = files.map(({ lines }) => lines).sort((a, b) => a - b)[Math.floor(files.length / 2)] ?? 0;
  return files.length >= MECHANICAL_MIN_FILES && median <= MECHANICAL_MEDIAN_LINES;
}

function scopeSignal({ pr, graph, files, reviewable, isRevert }: Change): PrSignal {
  const source = reviewable.filter(({ kind }) => kind === 'source');
  const areas = groupByArea(source.map((file) => ({ ...file, graphPaths: knownPaths(file) }))).filter(({ lines }) => lines >= MIN_AREA_LINES);
  const evidence = areas.flatMap(({ paths }) => paths.slice(0, 1));
  const fallbackEvidence = evidence.length > 0 ? evidence : pathsOf(largestFirst(files));
  const ok = (detail: string): PrSignal => signal('scope', 'ok', 'Scope looks focused', detail, fallbackEvidence);

  if (areas.length < UNRELATED_AREAS_NOTE) {
    return ok(areas.length === 0 ? 'No area has a substantial source change.' : `Source changes sit in ${plural(areas.length, 'area')}.`);
  }
  if (pr.draft || isRevert) return ok(`${plural(areas.length, 'area')} changed. Scope is not judged for drafts and reverts.`);
  if (isMechanical(source)) return ok(`${plural(source.length, 'source file')} changed by a few lines each, which looks like one repeated edit.`);

  const known = graph ? areasInGraph(areas, graph) : [];
  if (graph && known.length > 0) {
    const groups = unrelatedGroups(known, graph);
    if (groups.length < UNRELATED_AREAS_NOTE) return ok(`${plural(areas.length, 'area')} changed, and most are linked by imports.`);
    return signal('scope', groups.length >= UNRELATED_AREAS_WARN ? 'warn' : 'note', 'Several unrelated areas changed',
      `${plural(groups.length, 'part')} of this change have no import path between them. Smaller pull requests may be easier to review.`,
      groups.flatMap((group) => group[0]?.paths.slice(0, 1) ?? []));
  }
  if (areas.length < UNLINKED_AREAS_NOTE) return ok(`${plural(areas.length, 'area')} changed. Links between them are unknown.`);
  return signal('scope', 'note', 'Many areas changed',
    `${plural(areas.length, 'area')} changed. No dependency data was available to tell whether they are related.`, evidence);
}

function sizeSignal({ pr, files, reviewable, reviewableLines, isRevert }: Change): PrSignal {
  const derived = files.filter(({ kind }) => kind === 'derived').length;
  const removed = files.filter(({ kind, status }) => kind !== 'derived' && status === 'removed').length;
  const testLines = totalLines(reviewable.filter(({ kind }) => kind === 'test'));
  const detail = [
    `${pr.filesTruncated ? 'At least ' : ''}${plural(reviewableLines, 'line')} to review in ${plural(reviewable.length, 'file')}` +
      `${testLines > 0 ? `, ${testLines.toLocaleString('en-US')} of them in tests` : ''}.`,
    derived > 0 ? `Not counted: ${plural(derived, 'lock, generated or vendored file')}.` : '',
    removed > 0 ? `Not counted: ${plural(removed, 'deleted file')}.` : '',
  ].filter((part) => part !== '').join(' ');
  const evidence = pathsOf(largestFirst(reviewable.length > 0 ? reviewable : files));
  if (reviewableLines <= LARGE_CHANGE_LINES || pr.draft || isRevert) return signal('size', 'ok', 'Size', detail, evidence);
  return reviewableLines > VERY_LARGE_CHANGE_LINES
    ? signal('size', 'warn', 'Very large change', `${detail} Splitting it would make review easier.`, evidence)
    : signal('size', 'note', 'Large change', detail, evidence);
}

function sensitiveSignal({ files, isDependencyUpdate }: Change): PrSignal {
  // Old paths count too: moving a workflow or an auth check elsewhere can disable it.
  const matches = findSensitive(files.flatMap(knownPaths));
  if (matches.length === 0) {
    return signal('sensitive', 'ok', 'No sensitive paths',
      'No workflow, auth, crypto, install, container or dependency file was recognised by path.', pathsOf(files));
  }
  const evidence = matches.flatMap(({ paths }) => paths);
  // In a dependency update the manifest is the point of the change, not something a reviewer could miss.
  if (isDependencyUpdate && matches.every(({ paths }) => paths.every(isManifest))) {
    return signal('sensitive', 'ok', 'Dependency update', 'Only dependency files and docs changed.', evidence);
  }
  return signal('sensitive', 'note', 'Worth a closer look',
    `Touches ${matches.map(({ label }) => label).join(', ')}. Small edits here can have wide effects.`, evidence);
}

function generatedSignal({ pr, files }: Change): PrSignal {
  const live = files.filter(({ status }) => status !== 'removed');
  const locks = lockfilesWithoutManifest(pathsOf(files)).filter((path) => live.some((file) => file.path === path));
  const outputs = pathsOf(live.filter(({ path }) => isBuildOutput(path)));
  if (locks.length === 0 && outputs.length === 0) {
    const derived = files.filter(({ kind }) => kind === 'derived');
    return signal('generated', 'ok', 'Generated files look consistent',
      derived.length > 0 ? 'Each lockfile changed together with its manifest, and no build output changed on its own.' : 'No generated file changed.',
      pathsOf(derived.length > 0 ? derived : files));
  }
  if (pr.filesTruncated) {
    return signal('generated', 'ok', 'Generated files not checked',
      'GitHub did not list every changed file, so the matching sources may be missing here.', [...outputs, ...locks]);
  }
  const hasPossibleSource = files.some(({ path, kind }) =>
    isManifest(path) || isLockfile(path) || kind === 'source' || kind === 'support' || kind === 'other');
  if (outputs.length > 0 && !hasPossibleSource) {
    return signal('generated', 'warn', 'Build output changed without its source',
      `${plural(outputs.length, 'generated file')} changed, but nothing that would produce them did. The next build may overwrite this.`, outputs);
  }
  const titleNamesDependencies = /\b(bump|deps?|dependenc(y|ies)|lock ?files?|audit)\b/i.test(pr.title);
  if (locks.length > 0 && !titleNamesDependencies) {
    return signal('generated', 'note', 'Lockfile changed without its manifest',
      'This is normal for an indirect dependency update, and can also be left over from a local install.', locks);
  }
  return signal('generated', 'ok', 'Generated files look consistent',
    locks.length > 0 ? 'A lockfile changed on its own, which fits a dependency update.' : 'Build output changed together with other files.',
    [...outputs, ...locks]);
}

function impactedFiles(files: readonly PullFile[], graph: DependencyGraph): PrReport['impacted'] {
  return graph.dependents(files.flatMap(knownPaths)).sort((a, b) => a.distance - b.distance || byPath(a, b));
}

/** Signals are derived from paths, line counts, the title and the description. The author is never considered. */
export function analyzePullRequest(pr: PullRequest, graph: DependencyGraph | null): PrReport {
  const change = describeChange(pr, graph);
  return {
    signals: [
      descriptionSignal(change), testsSignal(change), scopeSignal(change),
      sizeSignal(change), sensitiveSignal(change), generatedSignal(change),
    ],
    changed: pr.files,
    impacted: graph ? impactedFiles(pr.files, graph) : [],
    impactKnown: graph !== null,
  };
}
