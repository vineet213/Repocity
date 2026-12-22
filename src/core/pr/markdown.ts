import { hasReadableImports, isCode } from '../files.ts';
import { plural } from '../text.ts';
import type { PrReport, PrSignal, PullRequest } from '../types.ts';
import { inlineCode, plainText } from './escape.ts';

/** First line of every report. The Action uses it to find the comment to update. */
export const REPORT_MARKER = '<!-- repocity-report -->';

/** GitHub rejects comments over 65,536 characters. The gap leaves room for a caller to add a notice. */
export const MAX_REPORT_CHARS = 60_000;
const MAX_IMPACTED_LISTED = 100;
const MAX_EVIDENCE_LISTED = 5;
const MAX_NOTES = 6;

const LEVEL_ORDER = { warn: 0, note: 1, ok: 2 } as const;
const LEVEL_LABEL = { warn: 'Check', note: 'Note', ok: 'OK' } as const;

function resultLine({ filesTruncated }: PullRequest, report: PrReport): string {
  const checks = report.signals.filter(({ level }) => level === 'warn').length;
  const notes = report.signals.filter(({ level }) => level === 'note').length;
  const parts = [checks > 0 ? plural(checks, 'thing to check', 'things to check') : '', notes > 0 ? plural(notes, 'note') : '']
    .filter((part) => part !== '');
  const quiet = filesTruncated ? 'nothing found in the files that were checked' : 'nothing needs attention';
  return `**RepoCity:** ${parts.length > 0 ? parts.join(', ') : quiet}`;
}

function impactSummary({ filesTruncated }: PullRequest, { changed, impacted, impactKnown }: PrReport): string {
  if (!impactKnown) return 'Impact on other files is unknown: no dependency map was available.';
  const unchecked = changed.filter(({ path }) => isCode(path) && !hasReadableImports(path)).length;
  const them = filesTruncated ? 'the listed ones' : 'them';
  const found =
    impacted.length > 0 ? `${plural(impacted.length, 'other file depends', 'other files depend')} on ${them}, directly or indirectly.`
    : unchecked === changed.length && unchecked > 0 ? ''
    : `No other JavaScript, TypeScript or Python file was found that imports ${them}.`;
  const gap = unchecked > 0
    ? `Impact is unknown for ${plural(unchecked, 'changed file')} in languages whose imports RepoCity cannot read.` : '';
  return [found, gap].filter((part) => part !== '').join(' ');
}

function changeLine(pr: PullRequest, report: PrReport): string {
  const files = `${pr.filesTruncated ? 'at least ' : ''}${plural(report.changed.length, 'file')}`;
  return `${inlineCode(pr.title)} changes ${files}. ${impactSummary(pr, report)}`;
}

function attentionItem({ id, level, title, detail, evidence }: PrSignal): string {
  // A missing description concerns the whole change, so listing files next to it adds nothing.
  const listed = id === 'description' ? '' : evidence.slice(0, MAX_EVIDENCE_LISTED).map(inlineCode).join(', ');
  const paths = listed === '' ? '' : `\n  ${listed}`;
  return `- **${LEVEL_LABEL[level]}: ${plainText(title)}.** ${plainText(detail)}${paths}`;
}

function details(summary: string, lines: readonly string[]): string {
  return `<details><summary>${summary}</summary>\n\n${lines.join('\n')}\n\n</details>`;
}

function impactedSection(impacted: PrReport['impacted'], budget: number): string {
  const lines: string[] = [];
  let used = 0;
  for (const { path, distance } of impacted.slice(0, MAX_IMPACTED_LISTED)) {
    const line = `- ${inlineCode(path)} ${distance === 1 ? 'direct' : `${distance} steps away`}`;
    if (used + line.length + 1 > budget) break;
    used += line.length + 1;
    lines.push(line);
  }
  const hidden = impacted.length - lines.length;
  if (hidden > 0) lines.push(`- and ${hidden.toLocaleString('en-US')} more`);
  return details(`Impacted files (${impacted.length.toLocaleString('en-US')})`, lines);
}

function cityLine(url: string): string {
  // Inside <>, only these characters could end the link early.
  return `[See this change in the city](<${url.replace(/[<>\\\s]/g, encodeURIComponent)}>)`;
}

/**
 * Comment body. All PR-supplied text is escaped.
 * `coverageNotes` are plain sentences about what the dependency map leaves out.
 * `cityUrl` is the full address of this pull request on a RepoCity site.
 */
export function renderReportMarkdown(
  pr: PullRequest, report: PrReport, coverageNotes: readonly string[] = [], cityUrl: string | null = null,
): string {
  const ordered = [...report.signals].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
  const attention = ordered.filter(({ level }) => level !== 'ok');
  const passed = ordered.filter(({ level }) => level === 'ok');
  const notes = [...coverageNotes];
  if (report.impactKnown) notes.push('Imports are read from JavaScript, TypeScript and Python files only, so importers in Vue, Svelte or other files are not listed.');
  if (report.impactKnown && report.changed.some(({ status, previousPath }) => status === 'renamed' && previousPath === undefined)) {
    notes.push('GitHub did not give the old path of every renamed file, so files that import those are not listed as impacted.');
  }

  const before = [REPORT_MARKER, resultLine(pr, report), changeLine(pr, report)];
  if (cityUrl !== null) before.push(cityLine(cityUrl));
  if (attention.length > 0) before.push(attention.map(attentionItem).join('\n'));
  const after: string[] = [];
  if (passed.length > 0) {
    after.push(details(`Other checks (${passed.length})`, passed.map(({ title, detail }) => `- ${plainText(title)}: ${plainText(detail)}`)));
  }
  const footer = ['Based on file paths, line counts, the title and the description. Signals are about the change and can be wrong.', ...notes.slice(0, MAX_NOTES).map(plainText)];
  after.push(`<sub>${footer.join(' ')}</sub>`);

  const fixedLength = [...before, ...after].join('\n\n').length;
  // 200 covers the section's own markup and separators.
  const impacted = report.impacted.length > 0 ? [impactedSection(report.impacted, MAX_REPORT_CHARS - fixedLength - 200)] : [];
  return [...before, ...impacted, ...after].join('\n\n') + '\n';
}
