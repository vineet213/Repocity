/** Control, bidi, zero-width and other characters that render as nothing or reorder what surrounds them. */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;

/** Joiners and variation selectors are left out: emoji and several scripts need them in ordinary names. */
const MISLEADING = /(?!\u200C|\u200D|[\uFE00-\uFE0F]|[\u{E0100}-\u{E01EF}])[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;

export function showInvisible(text: string): string {
  return text.replace(INVISIBLE, (char) => `\\u{${(char.codePointAt(0) ?? 0).toString(16).toUpperCase()}}`);
}

export function withoutInvisible(text: string): string {
  return text.replace(INVISIBLE, '');
}

/** Whether a name can look different from what it is. */
export function isMisleading(text: string): boolean {
  return MISLEADING.test(text);
}
