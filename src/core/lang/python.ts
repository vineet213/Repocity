export interface PythonImport {
  /** Leading dots: 0 for an absolute import. */
  level: number;
  module: string[];
  /** Null for `import a.b`. The names in `from a import b, c` may be submodules or attributes. */
  names: string[] | null;
}

export interface PythonModule { imports: PythonImport[]; exports: string[] }

interface Token {
  kind: 'word' | 'string' | 'punct' | 'newline';
  text: string;
  column: number;
}

const WORD = /[\p{ID_Start}_][\p{ID_Continue}]*/uy;
const STRING_PREFIX = /^(?:[rbuft]|[rbft]{2})$/i;

/** One forward pass; newlines inside brackets and after a backslash are dropped, as Python does. */
function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let position = 0;
  let lineStart = 0;
  let brackets = 0;

  while (position < source.length) {
    const char = source.charAt(position);
    const column = position - lineStart;
    if (char === '\n') {
      if (brackets === 0) tokens.push({ kind: 'newline', text: '\n', column });
      position += 1;
      lineStart = position;
      continue;
    }
    if (char === '#') {
      const newline = source.indexOf('\n', position);
      position = newline < 0 ? source.length : newline;
      continue;
    }
    if (char === '\\') {
      const length = source[position + 1] === '\r' ? 3 : 2;
      position += length;
      if (source[position - 1] === '\n') lineStart = position;
      continue;
    }
    if (char === '"' || char === "'") {
      const { text, end } = readString(source, position);
      tokens.push({ kind: 'string', text, column });
      position = end;
      continue;
    }
    WORD.lastIndex = position;
    const word = WORD.exec(source)?.[0];
    if (word) {
      position += word.length;
      const next = source[position];
      if (!((next === '"' || next === "'") && STRING_PREFIX.test(word))) tokens.push({ kind: 'word', text: word, column });
      continue;
    }
    if (char.trim() !== '') {
      if ('([{'.includes(char)) brackets += 1;
      if (')]}'.includes(char)) brackets = Math.max(0, brackets - 1);
      tokens.push({ kind: 'punct', text: char, column });
    }
    position += 1;
  }
  tokens.push({ kind: 'newline', text: '\n', column: 0 });
  return tokens;
}

function readString(source: string, open: number): { text: string; end: number } {
  const quote = source.charAt(open);
  const isTriple = source.startsWith(quote.repeat(3), open);
  const start = open + (isTriple ? 3 : 1);
  for (let position = start; position < source.length; position += 1) {
    const char = source[position];
    if (char === '\\') position += 1;
    else if (!isTriple && char === '\n') return { text: '', end: position };
    else if (char === quote && (!isTriple || source.startsWith(quote.repeat(3), position))) {
      return { text: source.slice(start, position), end: position + (isTriple ? 3 : 1) };
    }
  }
  return { text: '', end: source.length };
}

export function readPython(source: string): PythonModule {
  const tokens = tokenize(source);
  const imports: PythonImport[] = [];
  const publicNames = new Set<string>();
  const reexports = new Set<string>();
  let declaredAll: string[] | null = null;
  let index = 0;

  const word = (at: number): string | null => {
    const token = tokens[at];
    return token?.kind === 'word' ? token.text : null;
  };
  const punct = (at: number): string | null => {
    const token = tokens[at];
    return token?.kind === 'punct' ? token.text : null;
  };

  const readDottedName = (): string[] => {
    const parts: string[] = [];
    for (let part = word(index); part !== null; part = word(index)) {
      parts.push(part);
      index += 1;
      if (punct(index) !== '.') break;
      index += 1;
    }
    return parts;
  };
  /** Returns the alias in `x as alias`, if there is one. */
  const readAlias = (): string | null => {
    if (word(index) !== 'as') return null;
    index += 2;
    return word(index - 1);
  };

  const readImport = (): void => {
    index += 1;
    for (;;) {
      const module = readDottedName();
      if (module.length === 0) return;
      imports.push({ level: 0, module, names: null });
      readAlias();
      if (punct(index) !== ',') return;
      index += 1;
    }
  };

  const readFrom = (isTopLevel: boolean): void => {
    index += 1;
    let level = 0;
    for (; punct(index) === '.'; index += 1) level += 1;
    const module = word(index) === 'import' ? [] : readDottedName();
    if (word(index) !== 'import' || (level === 0 && module.length === 0)) return;
    index += 1;
    if (punct(index) === '(') index += 1;
    const names: string[] = [];
    for (;;) {
      const name = punct(index) === '*' ? '*' : word(index);
      if (name === null) break;
      names.push(name);
      index += 1;
      // `from .app import Flask as Flask` is the typed way to mark a re-export.
      if (readAlias() === name && isTopLevel) reexports.add(name);
      if (punct(index) !== ',') break;
      index += 1;
    }
    imports.push({ level, module, names });
  };

  const readTopLevelName = (): void => {
    const first = word(index);
    const keyword = first === 'async' ? word(index + 1) : first;
    if (keyword === 'def' || keyword === 'class') {
      publicNames.add(word(index + (first === 'async' ? 2 : 1)) ?? '_');
    } else if (first !== null && (punct(index + 1) === ':' || (punct(index + 1) === '=' && punct(index + 2) !== '='))) {
      if (first === '__all__') declaredAll = readAll();
      else publicNames.add(first);
    }
  };
  const readAll = (): string[] => {
    const names: string[] = [];
    for (let at = index + 1; at < tokens.length; at += 1) {
      const token = tokens[at];
      if (!token || token.kind === 'newline') break;
      if (token.kind === 'string') names.push(token.text);
    }
    return names;
  };

  while (index < tokens.length) {
    const start = index;
    const before = tokens[index - 1];
    const startsLine = !before || before.kind === 'newline';
    const startsStatement = startsLine || before.text === ';' || before.text === ':';
    if (startsStatement) {
      const isTopLevel = startsLine && tokens[index]?.column === 0;
      if (word(index) === 'import') readImport();
      else if (word(index) === 'from') readFrom(isTopLevel);
      else if (isTopLevel) readTopLevelName();
    }
    if (index === start) index += 1;
  }
  const exports = declaredAll ?? [...reexports, ...[...publicNames].filter((name) => !name.startsWith('_'))];
  return { imports, exports: [...new Set(exports)] };
}
