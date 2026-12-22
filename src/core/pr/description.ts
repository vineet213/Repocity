export type DescriptionState = 'empty' | 'template' | 'no-reason' | 'explained';

/** Enough to judge a description; keeps the work bounded for huge bodies. */
const MAX_BODY_CHARS = 20_000;
/** Longer prose is assumed to give its reason in words this check does not know. */
const LONG_PROSE_CHARS = 200;
/** The reason words are English, so mostly non-Latin text is not judged by them. */
const NON_LATIN_SHARE = 0.3;

const REASON =
  /\b(because|since|so that|so we|so you|in order to|due to|caus(e|es|ed|ing)|reason|motivation|why|avoid(s|ing)?|prevent(s|ing)?|fix(es|ed|ing)?|clos(e|es|ed)|resolv(e|es|ed)|address(es|ed)?|bug|issue|problem|regression|crash(es|ed|ing)?|fail(s|ed|ing|ure)?|broken|wrong|incorrect(ly)?|missing|currently|previously|used to|no longer|instead of|otherwise|need(s|ed)?|allow(s|ing)?|enabl(e|es|ing)|support(s|ing)?|ensur(e|es|ing)|make(s)? (it|sure)|lets?|requested|follow[- ]?up|deprecated|unused|slow(er)?|faster|when(ever)?)\b|#\d+|\bGH-\d+|https?:\/\//i;

/** Instructions left over from a pull request template. */
const PROMPT = new RegExp([
  String.raw`^please (describe|explain|include|provide|add|make sure|ensure|check|read|fill|delete|remove)\b`,
  String.raw`^(briefly |clearly )?(describe|explain|summari[sz]e) (the|your|what|why|how|any|this)\b`,
  String.raw`^(provide|include|add|write|enter|insert) (a|an|the|any|your)( \w+)? (summary|description|explanation|context|details|screenshots?)\b`,
  String.raw`^(replace|delete|remove) this (text|line|section|comment|template)\b`,
  String.raw`^thank(s| you) for (your|contributing|the)\b`,
  String.raw`^(what|why|how|which|does|is|are|did|have) .*\?$`,
].join('|'), 'i');
const PLACEHOLDER = /^(n\/?a|none|todo|tbd|wip|-+|\.+|…|no response)$/i;

/** A scan rather than a regex: a lazy match over many unclosed openers takes quadratic time. */
function withoutComments(text: string): string {
  let result = '';
  let position = 0;
  for (;;) {
    const open = text.indexOf('<!--', position);
    if (open < 0) return result + text.slice(position);
    result += text.slice(position, open);
    const close = text.indexOf('-->', open + 4);
    // GitHub hides everything after an unclosed comment.
    if (close < 0) return result;
    position = close + 3;
  }
}

function isTemplateLine(line: string): boolean {
  if (/^#{1,6}(\s|$)/.test(line) || /^[-*+]\s*\[[ xX]?\]/.test(line)) return true;
  const text = line.replace(/^[-*+>\s]+/, '').replace(/^[_*`]+|[_*`]+$/g, '').trim();
  if (text === '') return true;
  const isBareLabel = /^[^.!?]{1,40}:$/.test(text) || /^\*\*[^*]{1,60}\*\*:?$/.test(line);
  // "Fixes #" and "Closes #(issue)" with no number filled in.
  const isEmptyReference = /^(fix(es)?|close[sd]?|resolves?|issue|related to):?\s*#?\s*(\(?issue\)?)?$/i.test(text);
  return isBareLabel || isEmptyReference || PROMPT.test(text) || PLACEHOLDER.test(text);
}

function isMostlyNonLatin(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  const nonLatin = letters.filter((letter) => !/\p{Script=Latin}/u.test(letter));
  return letters.length > 0 && nonLatin.length / letters.length > NON_LATIN_SHARE;
}

export function assessDescription(body: string): DescriptionState {
  const text = body.slice(0, MAX_BODY_CHARS);
  if (text.trim() === '') return 'empty';
  const prose = withoutComments(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => !isTemplateLine(line))
    .join('\n');
  if (prose === '') return 'template';
  const explained = prose.length >= LONG_PROSE_CHARS || REASON.test(prose) || isMostlyNonLatin(prose);
  return explained ? 'explained' : 'no-reason';
}
