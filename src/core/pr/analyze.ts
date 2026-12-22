import { walk, type DependencyGraph } from '../graph.ts';
import { compareText, plural } from '../text.ts';
import type { PrReport, PrSignal, PullFile, PullRequest, SignalId, SignalLevel } from '../types.ts';
import { isLockfile, isManifest, lockfilesWithoutManifest } from './dependencies.ts';
import { assessDescription } from './description.ts';
import { isMisleading, withoutInvisible } from './invisible.ts';
import { canProduceOutput, hasInlineTests, isBuildOutput, kindOf, type FileKind } from './paths.ts';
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
/** Many files with only a few lines each is a codemod, not a mix of topics. */
const MECHANICAL_MIN_FILES = 10;
const MECHANICAL_MAX_LINES_PER_FILE = 20;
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
  /** Anyone can type this, so it only excuses a missing description. */
  isRevert: boolean;
  /**
   * Version bumps with their lockfile, and at most docs besides. Bumps replace
   * lines, so a manifest that grew is excluded: it may have gained an install script.
   */
  isDependencyUpdate: boolean;
}

const byPath = (a: { path: string }, b: { path: string }): number => compareText(a.path, b.path);
const pathsOf = (files: readonly { path: string }[]): string[] => files.map(({ path }) => path);
/** Every path a file is known by. The graph describes the base branch, where a renamed file still has its old path. */
const knownPaths = ({ path, status, previousPath }: PullFile): string[] =>
  status === 'renamed' && previousPath !== undefined ? [path, previousPath] : [path];
/** Hidden characters are ignored when classifying, so they cannot disguise what a file is. */
const visibleKind = (path: string): FileKind => kindOf(withoutInvisible(path));
const totalLines = (files: readonly ChangedFile[]): number => files.reduce((sum, file) => sum + file.lines, 0);
const largestFirst = (files: readonly ChangedFile[]): ChangedFile[] =>
  [...files].sort((a, b) => b.lines - a.lines || byPath(a, b));

function signal(id: SignalId, level: SignalLevel, title: string, detail: string, evidence: readonly string[] = []): PrSignal {
  return { id, level, title, detail, evidence: evidence.slice(0, MAX_EVIDENCE) };
}

function describeChange(pr: PullRequest, graph: DependencyGraph | null): Change {
  const files = pr.files
    .map((file) => ({ ...file, kind: visibleKind(file.path), lines: file.additions + file.deletions }))
    .sort(byPath);
  const reviewable = files.filter((file) => file.kind !== 'derived' && file.status !== 'removed');
  const reviewableLines = totalLines(reviewable);
  const isDependencyFile = (path: string): boolean => isManifest(path) || isLockfile(path);
  return {
    pr, graph, files, reviewable, reviewableLines,
    isSmall: reviewableLines <= SMALL_CHANGE_LINES && !pr.filesTruncated,
    isRevert: /^Revert "/.test(pr.title) || /^Reverts [\w.-]+\/[\w.-]+#\d+/m.test(pr.body),
    isDependencyUpdate:
      !pr.filesTruncated &&
      files.some(({ path, status }) => isLockfile(path) && status !== 'removed') &&
      files.every(({ path, additions, deletions }) => !isManifest(path) || additions === deletions) &&
      files.every(({ path, kind }) => kind === 'docs' || isDependencyFile(path)),
  };
}

function descriptionSignal({ pr, files, isSmall, isRevert, isDependencyUpdate, reviewable }: Change): PrSignal {
  const state = assessDescription(pr.body);
  const evidence = pathsOf(largestFirst(files));
  if (state === 'explained') {
    return signal('description', 'ok', 'Description has some context',
      'It has a link, an issue reference, a word that usually introduces a reason, or longer text. Whether it is accurate is not checked.', evidence);
  }
  const exemption =
    pr.draft ? 'This is a draft, so the description can still be filled in.'
    : isRevert ? 'This is a revert, so the original change carries the context.'
    : isDependencyUpdate ? 'Only dependency files and docs changed, so the diff speaks for itself.'
    : isSmall ? 'The change is small enough to read without one.'
    : null;
  if (exemption) return signal('description', 'ok', pr.draft ? 'Description can wait' : 'Description not required', exemption, evidence);

  if (state === 'no-reason') {
    return signal('description', 'note', 'Description may not say why',
      'It says what changed, but no reason or linked issue was found. One sentence on the reason helps reviewers.', evidence);
  }
  const level = !pr.filesTruncated && reviewable.every(({ kind }) => kind === 'docs') ? 'note' : 'warn';
  return state === 'empty'
    ? signal('description', level, 'Description is empty', 'A sentence on what changed and why would help reviewers.', evidence)
    : signal('description', level, 'Description is only a template',
      'It has headings, prompts or a checklist, but no text about this change.', evidence);
}

/** Source files that no existing test imports, directly or through other files. */
function withoutTestCoverage(source: readonly ChangedFile[], tests: readonly string[], graph: DependencyGraph): ChangedFile[] {
  const covered = new Set(walk(tests, (path) => graph.importsOf(path)).map(({ path }) => path));
  return source.filter((file) => !knownPaths(file).some((path) => covered.has(path)));
}

function testsSignal({ pr, graph, files, reviewable }: Change): PrSignal {
  const source = largestFirst(reviewable.filter(({ kind }) => kind === 'source'));
  if (source.length === 0) {
    return pr.filesTruncated
      ? signal('tests', 'ok', 'Tests not checked', 'The listed files contain no application source. Files that were not listed may.', pathsOf(files))
      : signal('tests', 'ok', 'No tests expected', 'No application source was added or edited.', pathsOf(files));
  }
  const tests = files.filter(({ kind }) => kind === 'test');
  const updatedTests = tests.filter(({ status, lines }) => status !== 'removed' && lines > 0);
  if (updatedTests.length > 0) {
    return signal('tests', 'ok', 'Tests changed with the source',
      `${plural(updatedTests.length, 'test file')} changed alongside ${plural(source.length, 'source file')}.`, pathsOf(updatedTests));
  }

  const judged = source.filter(({ path }) => !hasInlineTests(path));
  const lines = totalLines(judged);
  const exemption =
    judged.length === 0 ? 'Tests in this language usually live inside source files, so file paths cannot show whether they changed.'
    : pr.draft ? 'No test file changed yet. This is a draft, so tests may still follow.'
    : lines <= SMALL_CHANGE_LINES ? `Only ${plural(lines, 'source line')} changed, so new tests may not be needed.`
    : null;
  if (exemption) return signal('tests', 'ok', 'Tests not checked', exemption, pathsOf(source));

  const evidence = pathsOf(judged);
  const summary = `${plural(lines, 'line')} changed in ${plural(judged.length, 'source file')}, with no test file added or updated${pr.filesTruncated ? ' among the listed files' : ''}.`;
  const removedTests = tests.filter(({ status }) => status === 'removed');
  if (removedTests.length > 0) {
    return signal('tests', 'warn', 'Tests were removed, none updated',
      `${summary} ${plural(removedTests.length, 'test file was', 'test files were')} deleted.`, [...pathsOf(removedTests), ...evidence]);
  }
  const existing = graph?.dependents(judged.flatMap(knownPaths)).filter(({ path }) => kindOf(path) === 'test') ?? [];
  // Judged file by file: one tested file must not excuse a large untested one next to it.
  const uncovered = graph ? withoutTestCoverage(judged, pathsOf(existing), graph) : judged;
  const level = totalLines(uncovered) >= UNTESTED_WARN_LINES ? 'warn' : 'note';
  if (existing.length > 0) {
    return signal('tests', level, 'No tests changed',
      `${summary} ${plural(existing.length, 'existing test file depends', 'existing test files depend')} on this change; check that the new behaviour is covered.`,
      [...evidence.slice(0, MAX_EVIDENCE / 2), ...pathsOf(existing)]);
  }
  return signal('tests', level, 'No tests changed', summary, evidence);
}

function isMechanical(files: readonly ChangedFile[]): boolean {
  return files.length >= MECHANICAL_MIN_FILES && files.every(({ lines }) => lines <= MECHANICAL_MAX_LINES_PER_FILE);
}

function scopeSignal({ pr, graph, files, reviewable }: Change): PrSignal {
  const source = reviewable.filter(({ kind }) => kind === 'source');
  const areas = groupByArea(source.map((file) => ({ ...file, graphPaths: knownPaths(file) }))).filter(({ lines }) => lines >= MIN_AREA_LINES);
  const evidence = areas.flatMap(({ paths }) => paths.slice(0, 1));
  const fallbackEvidence = evidence.length > 0 ? evidence : pathsOf(largestFirst(files));
  const ok = (detail: string): PrSignal => 
    signal('scope', 'ok', pr.filesTruncated ? 'Scope of the listed files' : 'Scope looks focused', detail, fallbackEvidence);
  const among = pr.filesTruncated ? ' among the listed files' : '';

  if (areas.length < UNRELATED_AREAS_NOTE) {
    return ok(source.length === 0
      ? `No application source was added or edited${among}.`
      : `Fewer than ${UNRELATED_AREAS_NOTE} areas have ${MIN_AREA_LINES} or more changed source lines${among}.`);
  }
  if (pr.draft) return ok(`${plural(areas.length, 'area')} changed. Scope is not judged for drafts.`);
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

function sizeSignal({ pr, files, reviewable, reviewableLines }: Change): PrSignal {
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
  if (pr.filesTruncated) {
    // Always a warning: otherwise, filler files could push a change out of sight of every other check.
    return signal('size', 'warn', 'Not every changed file was checked',
      `Only the first ${plural(files.length, 'file')} could be listed, and every check here covers those alone. ${detail}`, evidence);
  }
  if (reviewableLines <= LARGE_CHANGE_LINES || pr.draft) return signal('size', 'ok', 'Size', detail, evidence);
  return reviewableLines > VERY_LARGE_CHANGE_LINES
    ? signal('size', 'warn', 'Very large change', `${detail} Splitting it would make review easier.`, evidence)
    : signal('size', 'note', 'Large change', detail, evidence);
}

function sensitiveSignal({ pr, files, isDependencyUpdate }: Change): PrSignal {
  // Old paths count too: moving a workflow or an auth check elsewhere can disable it.
  const matches = findSensitive(files.flatMap(knownPaths));
  const evidence = matches.flatMap(({ paths }) => paths);
  const touched = `Touches ${matches.map(({ label }) => label).join(', ')}.`;
  // Deleting such a file, or renaming it to a clean name, is the fix.
  const misleading = pathsOf(files.filter(({ status }) => status !== 'removed')).filter(isMisleading);
  if (misleading.length > 0) {
    return signal('sensitive', 'warn', 'File names contain hidden characters',
      `${plural(misleading.length, 'path has', 'paths have')} control, bidirectional or zero-width characters, which can make a name look like another.` +
        (matches.length > 0 ? ` ${touched}` : ''), [...new Set([...misleading, ...evidence])]);
  }
  if (matches.length === 0) {
    return signal('sensitive', 'ok', pr.filesTruncated ? 'No sensitive paths among the listed files' : 'No sensitive paths',
      `No workflow, auth, crypto, install, container or dependency manifest was recognised by path${pr.filesTruncated ? ', but only the listed files were checked' : ''}.`,
      pathsOf(files));
  }
  // In a dependency update the manifest is the point of the change, not something a reviewer could miss.
  if (isDependencyUpdate && matches.every(({ paths }) => paths.every(isManifest))) {
    return signal('sensitive', 'ok', 'Dependency update', 'Versions changed in dependency files, and nothing else but docs.', evidence);
  }
  return signal('sensitive', 'note', 'Worth a closer look',
    `${touched} Small edits here can have wide effects.`, evidence);
}

function generatedSignal({ pr, files }: Change): PrSignal {
  const live = files.filter(({ status }) => status !== 'removed');
  const locks = lockfilesWithoutManifest(pathsOf(files)).filter((path) => live.some((file) => file.path === path));
  const outputs = pathsOf(live.filter(({ path }) => isBuildOutput(path)));
  if (locks.length === 0 && outputs.length === 0) {
    const lockfiles = pathsOf(live.filter(({ path }) => isLockfile(path)));
    if (pr.filesTruncated) {
      return signal('generated', 'ok', 'Generated files not fully checked',
        'No mismatch was found among the listed files. Files that were not listed may have one.', pathsOf(files));
    }
    return lockfiles.length > 0
      ? signal('generated', 'ok', 'Lockfile looks consistent', 'No lockfile changed without a manifest of its kind.', lockfiles)
      : signal('generated', 'ok', 'No generated files to check', 'No lockfile or build output was added or edited.', pathsOf(files));
  }
  if (pr.filesTruncated) {
    return signal('generated', 'ok', 'Generated files not checked',
      'GitHub did not list every changed file, so the matching sources may be missing here.', [...outputs, ...locks]);
  }
  const titleNamesDependencies = /\b(bump|deps?|dependenc(y|ies)|lock ?files?|audit)\b/i.test(pr.title);
  const hasPossibleSource = files.some(({ path, kind }) =>
    isManifest(path) || (titleNamesDependencies && isLockfile(path)) || canProduceOutput(path, kind));
  if (outputs.length > 0 && !hasPossibleSource) {
    return signal('generated', 'warn', 'Build output changed without its source',
      `${plural(outputs.length, 'generated file')} changed, but no source or configuration that could produce them did. The next build may overwrite this.`, outputs);
  }
  if (locks.length > 0 && !titleNamesDependencies) {
    return signal('generated', 'note', 'Lockfile changed without its manifest',
      'This is normal for an indirect dependency update, and can also be left over from a local install.', locks);
  }
  return signal('generated', 'ok', 'Generated files look consistent',
    locks.length > 0 ? 'A lockfile changed without its manifest, which fits the dependency update named in the title.' : 'Build output changed together with other files.',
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
