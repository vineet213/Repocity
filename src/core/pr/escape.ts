const MAX_CODE_CHARS = 160;
const MAX_TEXT_CHARS = 400;

/** Control, bidi, zero-width and other characters that render as nothing or reorder what surrounds them. */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;

function showInvisible(text: string): string {
  return text.replace(INVISIBLE, (char) => `\\u{${(char.codePointAt(0) ?? 0).toString(16).toUpperCase()}}`);
}

/** Keeps both ends, because the file name is usually the useful part of a path. */
function shorten(text: string, limit: number): string {
  const chars = [...text];
  if (chars.length <= limit) return text;
  const half = Math.floor((limit - 1) / 2);
  return `${chars.slice(0, half).join('')}…${chars.slice(-half).join('')}`;
}

/**
 * Untrusted text as a Markdown code span. Entities or backslashes are not
 * enough: GitHub decodes them before it links mentions, issues and URLs. It
 * never does that inside code. The fence is longer than any run of backticks
 * in the text, so the text cannot close it.
 */
export function inlineCode(untrusted: string): string {
  const text = shorten(showInvisible(untrusted), MAX_CODE_CHARS);
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longestRun + 1);
  // Without padding, a leading backtick would join the fence, and Markdown strips one space from each side.
  const pad = /^[ `]|[ `]$/.test(text) || text === '' ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

/** For prose written by RepoCity. Escaped anyway, so a future detail that quotes a path stays harmless. */
export function plainText(text: string): string {
  return shorten(showInvisible(text), MAX_TEXT_CHARS)
    .replace(/@|#(?=\d)|:(?=\/\/)|\bwww(?=\.)/gi, (match) => `${match}\u200B`)
    .replace(/[&<>"'`*_~[\]()!|\\{}$]/g, (char) => `&#${char.charCodeAt(0)};`);
}
