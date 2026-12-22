export type JsonObject = Readonly<Record<string, unknown>>;

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** JSON with comments and trailing commas, as used by tsconfig.json. Undefined when malformed. */
export function parseJsonWithComments(text: string): unknown {
  const output: string[] = [];
  /** Position in `output` of a comma with nothing but whitespace after it. */
  let trailingComma = -1;
  let position = text.startsWith('\ufeff') ? 1 : 0;
  while (position < text.length) {
    const char = text.charAt(position);
    if (char === '/' && text[position + 1] === '/') {
      const newline = text.indexOf('\n', position);
      position = newline < 0 ? text.length : newline;
      continue;
    }
    if (char === '/' && text[position + 1] === '*') {
      const close = text.indexOf('*/', position + 2);
      position = close < 0 ? text.length : close + 2;
      continue;
    }
    let end = position + 1;
    if (char === '"') {
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      end += 1;
    }
    if ((char === '}' || char === ']') && trailingComma >= 0) output[trailingComma] = '';
    if (char === ',') trailingComma = output.length;
    else if (char.trim() !== '') trailingComma = -1;
    output.push(text.slice(position, end));
    position = end;
  }
  return parseJson(output.join(''));
}
