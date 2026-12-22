/** What a source file imports and exports, before specifiers are resolved to files. */
export interface ScriptModule { specifiers: string[]; exports: string[] }

/** Listed among the exports of a file that has `export * from`, whose names are not known here. */
export const EXPORT_ALL = '*';

interface Token {
  kind: 'word' | 'string' | 'punct' | 'value';
  text: string;
  /** First token on its line. */
  startsLine: boolean;
  /** Number of enclosing curly braces. */
  depth: number;
}

const WORD = /[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*/uy;
const NUMBER = /\d[\w.]*/y;
/** After these words a slash starts a regular expression rather than a division. */
const OPERATOR_WORDS = new Set([
  'return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'instanceof', 'new', 'void', 'delete', 'throw', 'yield', 'await', 'default',
]);

function matchAt(pattern: RegExp, source: string, position: number): string | null {
  pattern.lastIndex = position;
  return pattern.exec(source)?.[0] ?? null;
}

/**
 * A single forward pass: every branch moves `position` on and nothing is rescanned, so the
 * cost is linear whatever the input. JSX text is lexed as code; a stray apostrophe in it
 * loses the rest of that line only.
 */
function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  /** Brace depths at which a template literal substitution was opened. */
  const substitutions: number[] = [];
  let position = source.startsWith('#!') ? endOfLine(source, 0) : 0;
  let depth = 0;
  let startsLine = true;

  const push = (kind: Token['kind'], text: string): void => {
    tokens.push({ kind, text, startsLine, depth });
    startsLine = false;
  };

  /** Reads template text from `position` up to the closing backtick or the next `${`. */
  const readTemplate = (isStart: boolean): void => {
    const start = position;
    while (position < source.length) {
      const char = source[position];
      if (char === '\\') { position += 2; continue; }
      if (char === '`') {
        const text = source.slice(start, position);
        position += 1;
        if (isStart) push('string', text);
        else push('value', '`');
        return;
      }
      if (char === '$' && source[position + 1] === '{') {
        position += 2;
        push('punct', '${');
        substitutions.push(depth);
        return;
      }
      position += 1;
    }
  };

  while (position < source.length) {
    const char = source.charAt(position);
    if (char === '\n') { startsLine = true; position += 1; continue; }
    if (char === ' ' || char === '\t' || char === '\r') { position += 1; continue; }

    if (char === '/') {
      const next = source[position + 1];
      if (next === '/') { position = endOfLine(source, position); continue; }
      if (next === '*') {
        const close = source.indexOf('*/', position + 2);
        position = close < 0 ? source.length : close + 2;
        continue;
      }
      if (startsRegex(tokens.at(-1))) {
        position = endOfRegex(source, position);
        push('value', '/');
        continue;
      }
    }

    if (char === '"' || char === "'") {
      const end = endOfQuoted(source, position);
      const isClosed = source[end] === char;
      if (isClosed) push('string', source.slice(position + 1, end));
      // Going back to the opening quote of an unclosed string would make hostile input quadratic.
      position = isClosed ? end + 1 : end;
      continue;
    }
    if (char === '`') { position += 1; readTemplate(true); continue; }
    if (char === '}' && substitutions.at(-1) === depth) {
      substitutions.pop();
      position += 1;
      readTemplate(false);
      continue;
    }

    const word = matchAt(WORD, source, position);
    if (word) { push('word', word); position += word.length; continue; }
    const number = matchAt(NUMBER, source, position);
    if (number) { push('value', number); position += number.length; continue; }

    if (char === '}') depth = Math.max(0, depth - 1);
    push('punct', char);
    if (char === '{') depth += 1;
    position += 1;
  }
  return tokens;
}

function endOfLine(source: string, position: number): number {
  const newline = source.indexOf('\n', position);
  return newline < 0 ? source.length : newline;
}

/** Index of the closing quote, or of the line break or end of input that comes first. */
function endOfQuoted(source: string, open: number): number {
  const quote = source[open];
  for (let position = open + 1; position < source.length; position += 1) {
    const char = source[position];
    if (char === '\\') position += 1;
    else if (char === quote || char === '\n') return position;
  }
  return source.length;
}

function startsRegex(previous: Token | undefined): boolean {
  if (!previous) return true;
  if (previous.kind === 'word') return OPERATOR_WORDS.has(previous.text);
  // '<' covers JSX closing tags, which are far more common than comparing with a regex.
  return previous.kind === 'punct' && !')]}<'.includes(previous.text);
}

function isValueEnd(token: Token | undefined): boolean {
  return token !== undefined && (token.kind !== 'punct' || ')]}'.includes(token.text));
}

function endOfRegex(source: string, open: number): number {
  let inClass = false;
  for (let position = open + 1; position < source.length; position += 1) {
    const char = source[position];
    if (char === '\n') return position;
    if (char === '\\') position += 1;
    else if (char === '[') inClass = true;
    else if (char === ']') inClass = false;
    else if (char === '/' && !inClass) return position + 1;
  }
  return source.length;
}

export function readScript(source: string): ScriptModule {
  const tokens = tokenize(source);
  const specifiers = new Set<string>();
  const exports = new Set<string>();

  const text = (index: number): string | null => {
    const token = tokens[index];
    return token && token.kind !== 'string' ? token.text : null;
  };
  const string = (index: number): string | null => {
    const token = tokens[index];
    return token?.kind === 'string' ? token.text : null;
  };
  const word = (index: number): string | null => {
    const token = tokens[index];
    return token?.kind === 'word' ? token.text : null;
  };
  const addSpecifier = (specifier: string | null): void => { if (specifier) specifiers.add(specifier); };
  const addExport = (name: string | null): void => { if (name) exports.add(name); };

  /** `import('x')` and `require('x')`: only literals can be resolved. */
  const readCall = (open: number): void => {
    const after = text(open + 2);
    if (text(open) === '(' && (after === ')' || after === ',')) addSpecifier(string(open + 1));
  };

  /** Reads `a, { b as c } from 'x'`. Returns the index of the first token it did not consume. */
  const readImportClause = (start: number): number => {
    let index = start;
    for (; index < tokens.length; index += 1) {
      const token = tokens[index];
      if (!token) break;
      if (token.kind === 'word') {
        if (token.text === 'from' && string(index + 1) !== null) {
          addSpecifier(string(index + 1));
          return index + 2;
        }
        if (token.startsLine && (token.text === 'import' || token.text === 'export')) break;
      } else if (token.kind === 'string' ? !['{', ','].includes(text(index - 1) ?? '') : !'{},*'.includes(token.text)) {
        break;
      }
    }
    return index;
  };

  /** Adds the outer names of `{ a, b as c }`. Returns the index after the closing brace. */
  const readExportList = (open: number): number => {
    let last: string | null = null;
    let index = open + 1;
    for (; index < tokens.length; index += 1) {
      const symbol = text(index);
      if (symbol === ',' || symbol === '}') {
        addExport(last);
        last = null;
        if (symbol === '}') return index + 1;
      } else {
        last = word(index) ?? string(index);
        if (last === null) break;
      }
    }
    return index;
  };

  /** `{ a, b: c, d = 1 }` in a declaration or an object literal; nested values are skipped. */
  const readObjectNames = (open: number, side: 'key' | 'binding'): void => {
    const inner = (tokens[open]?.depth ?? 0) + 1;
    let brackets = 0;
    for (let index = open + 1; index < tokens.length; index += 1) {
      const token = tokens[index];
      if (!token || token.depth < inner) return;
      if (token.kind === 'punct' && '(['.includes(token.text)) brackets += 1;
      if (token.kind === 'punct' && ')]'.includes(token.text)) brackets -= 1;
      if (token.depth !== inner || brackets > 0 || token.kind !== 'word') continue;
      const before = text(index - 1);
      const after = text(index + 1);
      const isKey = (before === '{' || before === ',') && (after === ':' || after === ',' || after === '}' || after === '(');
      const isBinding = (before === '{' || before === ',' || before === ':') && (after === ',' || after === '}' || after === '=');
      if (side === 'key' ? isKey : isBinding) addExport(token.text);
    }
  };

  /** True where an `export` or `import` keyword would begin a statement. */
  const startsStatement = (index: number): boolean => {
    const previous = text(index - 1);
    return (tokens[index]?.startsLine ?? false) || previous === ';' || previous === '}';
  };

  /** `a = 1, { b } = c`: a comma separates variables only outside brackets, generics and initialisers. */
  const readVariables = (start: number): void => {
    const depth = tokens[start]?.depth ?? 0;
    let brackets = 0;
    for (let index = start; index < tokens.length; index += 1) {
      const token = tokens[index];
      const previous = tokens[index - 1];
      if (!token || token.depth < depth || text(index) === ';') return;
      if (index > start && token.depth === 0 && word(index) === 'export' && startsStatement(index)) return;
      const isSymbol = token.kind === 'punct';
      const separated = index === start || (brackets === 0 && token.depth === depth && text(index - 1) === ',');
      if (separated && isSymbol && token.text === '{') readObjectNames(index, 'binding');
      else if (index === start || (separated && [':', '='].includes(text(index + 1) ?? ''))) addExport(word(index));
      // Without a semicolon, a word on a new line after a complete value starts another statement.
      else if (brackets === 0 && token.depth === depth && token.startsLine && token.kind === 'word' && isValueEnd(previous)) return;
      if (isSymbol && '([<'.includes(token.text)) brackets += 1;
      if (isSymbol && (')]'.includes(token.text) || (token.text === '>' && text(index - 1) !== '='))) brackets = Math.max(0, brackets - 1);
    }
  };

  const readDeclaration = (start: number): void => {
    let index = start;
    while (['async', 'declare', 'abstract'].includes(word(index) ?? '')) index += 1;
    const keyword = word(index);
    if (keyword === 'default') { addExport('default'); return; }
    if (keyword === 'const' && word(index + 1) === 'enum') { addExport(word(index + 2)); return; }
    if (keyword === 'const' || keyword === 'let' || keyword === 'var') {
      readVariables(index + 1);
    } else if (keyword === 'function') {
      addExport(word(text(index + 1) === '*' ? index + 2 : index + 1));
    } else if (['class', 'enum', 'interface', 'type', 'namespace', 'module'].includes(keyword ?? '')) {
      addExport(word(index + 1));
    }
  };

  const readExport = (index: number): number => {
    const start = word(index + 1) === 'type' && ['{', '*'].includes(text(index + 2) ?? '') ? index + 2 : index + 1;
    if (text(start) === '{') {
      const end = readExportList(start);
      if (word(end) === 'from') addSpecifier(string(end + 1));
      return end;
    }
    if (text(start) === '*') {
      addExport(word(start + 1) === 'as' ? word(start + 2) ?? string(start + 2) : EXPORT_ALL);
      return readImportClause(start);
    }
    readDeclaration(start);
    return index + 1;
  };

  /** `module.exports = ...`, with `index` just after the equals sign. */
  const readCommonJsValue = (index: number): void => {
    const keyword = word(index);
    if (text(index) === '{') readObjectNames(index, 'key');
    else if (keyword === 'function' || keyword === 'class') addExport(word(index + 1));
    else if (keyword && (text(index + 1) === ';' || (tokens[index + 1]?.startsLine ?? true))) addExport(keyword);
  };

  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index];
    const previous = text(index - 1);
    let next = index + 1;
    if (token?.kind === 'word' && previous !== '.') {
      if (token.text === 'import') {
        if (text(index + 1) === '(') readCall(index + 1);
        else if (startsStatement(index) && string(index + 1) !== null) addSpecifier(string(index + 1));
        else if (startsStatement(index)) next = Math.max(next, readImportClause(index + 1));
      } else if (token.text === 'require') {
        readCall(index + 1);
      } else if (token.depth === 0 && token.text === 'export' && startsStatement(index)) {
        next = Math.max(next, readExport(index));
      } else if (token.depth === 0 && (token.text === 'exports' || token.text === 'module')) {
        const target = token.text === 'exports' ? index : index + 2;
        if (token.text === 'exports' || (text(index + 1) === '.' && word(target) === 'exports')) {
          if (text(target + 1) === '.' && text(target + 3) === '=') addExport(word(target + 2));
          else if (text(target + 1) === '=' && target !== index) readCommonJsValue(target + 2);
        }
      }
    }
    index = next;
  }
  return { specifiers: [...specifiers], exports: [...exports] };
}
