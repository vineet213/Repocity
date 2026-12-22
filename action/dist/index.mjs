// action/run.ts
import { readFile } from "node:fs/promises";

// src/core/files.ts
var CODE_LANGUAGES = {
  ts: "TypeScript",
  tsx: "TypeScript",
  mts: "TypeScript",
  cts: "TypeScript",
  js: "JavaScript",
  jsx: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  py: "Python",
  pyi: "Python",
  pyx: "Python",
  go: "Go",
  rs: "Rust",
  java: "Java",
  kt: "Kotlin",
  kts: "Kotlin",
  scala: "Scala",
  groovy: "Groovy",
  c: "C",
  h: "C",
  cc: "C++",
  cpp: "C++",
  cxx: "C++",
  hpp: "C++",
  hh: "C++",
  cs: "C#",
  fs: "F#",
  rb: "Ruby",
  php: "PHP",
  swift: "Swift",
  m: "Objective-C",
  mm: "Objective-C",
  dart: "Dart",
  ex: "Elixir",
  exs: "Elixir",
  erl: "Erlang",
  hs: "Haskell",
  ml: "OCaml",
  clj: "Clojure",
  lua: "Lua",
  r: "R",
  jl: "Julia",
  zig: "Zig",
  nim: "Nim",
  pl: "Perl",
  sol: "Solidity",
  sh: "Shell",
  bash: "Shell",
  zsh: "Shell",
  ps1: "PowerShell",
  sql: "SQL",
  vue: "Vue",
  svelte: "Svelte",
  astro: "Astro",
  glsl: "GLSL",
  wgsl: "WGSL"
};
var OTHER_LANGUAGES = {
  html: "HTML",
  htm: "HTML",
  css: "CSS",
  scss: "CSS",
  sass: "CSS",
  less: "CSS",
  json: "JSON",
  jsonc: "JSON",
  json5: "JSON",
  yml: "YAML",
  yaml: "YAML",
  toml: "TOML",
  xml: "XML",
  md: "Markdown",
  mdx: "Markdown",
  rst: "reStructuredText"
};
var CODE_BY_EXTENSION = new Map(Object.entries(CODE_LANGUAGES));
var OTHER_BY_EXTENSION = new Map(Object.entries(OTHER_LANGUAGES));
var SCRIPT_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
var PYTHON_FILE = /\.pyi?$/i;
var INCIDENTAL_DIRECTORIES = /* @__PURE__ */ new Set([
  "node_modules",
  "bower_components",
  "vendor",
  "vendors",
  "vendored",
  "_vendor",
  "third_party",
  "third-party",
  "dist",
  "generated",
  "__generated__",
  "__snapshots__",
  ".yarn"
]);
var LOCK_FILES = /* @__PURE__ */ new Set(["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "bun.lockb", "go.sum"]);
var INCIDENTAL_NAME = /\.lock$|\.map$|\.snap$|[.-]min\.(?:[cm]?js|css)$|\.(?:generated|gen)\.[a-z]+$|_pb2(?:_grpc)?\.pyi?$|\.pb\.go$/i;
var TEST_DIRECTORIES = /* @__PURE__ */ new Set(["test", "tests", "__tests__", "spec", "specs", "e2e", "runtime-tests", "integration-tests"]);
var TEST_NAME = /[.-](?:test|spec)\.[a-z]+$|^test_.*\.py$|_test\.(?:py|go|rb|exs|dart)$|(?:Test|Tests|Spec)\.(?:java|kt|cs|swift|scala)$|^conftest\.py$/;
var SUPPORT_DIRECTORIES = /* @__PURE__ */ new Set([
  "example",
  "examples",
  "docs",
  "doc",
  "demo",
  "demos",
  "benchmark",
  "benchmarks",
  "bench",
  "fixtures",
  "__fixtures__",
  "scripts",
  "website",
  ".github",
  "templates",
  "__benchmarks__",
  "playground",
  "playgrounds",
  "packages-private"
]);
var MAX_PATH_LENGTH = 1024;
var MAX_PATH_DEPTH = 64;
function baseName(path) {
  return path.slice(path.lastIndexOf("/") + 1);
}
function directoryOf(path) {
  return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}
function extensionOf(path) {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}
function hasDirectory(path, names) {
  return path.split("/").slice(0, -1).some((part) => names.has(part.toLowerCase()));
}
function languageOf(path) {
  const extension = extensionOf(path);
  return CODE_BY_EXTENSION.get(extension) ?? OTHER_BY_EXTENSION.get(extension) ?? "Other";
}
function isCode(path) {
  return CODE_BY_EXTENSION.has(extensionOf(path));
}
function isScript(path) {
  return SCRIPT_FILE.test(path);
}
function isPython(path) {
  return PYTHON_FILE.test(path);
}
function hasReadableImports(path) {
  return isScript(path) || isPython(path);
}
function isIncidental(path) {
  const name = baseName(path);
  return LOCK_FILES.has(name) || INCIDENTAL_NAME.test(name) || hasDirectory(path, INCIDENTAL_DIRECTORIES);
}
function isTest(path) {
  return TEST_NAME.test(baseName(path)) || hasDirectory(path, TEST_DIRECTORIES);
}
function isSupport(path) {
  return hasDirectory(path, SUPPORT_DIRECTORIES);
}
var LONE_SURROGATE = new RegExp("\\p{Surrogate}", "gu");
function hasLoneSurrogate(value) {
  return value.search(LONE_SURROGATE) >= 0;
}
function replaceLoneSurrogates(value) {
  return value.replace(LONE_SURROGATE, "\uFFFD");
}
function isRepoPath(path) {
  if (path === "" || path.length > MAX_PATH_LENGTH) return false;
  if (/[\u0000-\u001f\u007f]/.test(path) || hasLoneSurrogate(path)) return false;
  const parts = path.split("/");
  return parts.length <= MAX_PATH_DEPTH && parts.every((part) => part !== "" && part !== "." && part !== "..");
}

// src/core/lang/javascript.ts
var EXPORT_ALL = "*";
var WORD = /[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*/uy;
var NUMBER = /\d[\w.]*/y;
var OPERATOR_WORDS = /* @__PURE__ */ new Set([
  "return",
  "typeof",
  "case",
  "do",
  "else",
  "in",
  "of",
  "instanceof",
  "new",
  "void",
  "delete",
  "throw",
  "yield",
  "await",
  "default"
]);
function matchAt(pattern, source, position) {
  pattern.lastIndex = position;
  return pattern.exec(source)?.[0] ?? null;
}
function tokenize(source) {
  const tokens = [];
  const substitutions = [];
  let position = source.startsWith("#!") ? endOfLine(source, 0) : 0;
  let depth = 0;
  let startsLine = true;
  const push = (kind, text2) => {
    tokens.push({ kind, text: text2, startsLine, depth });
    startsLine = false;
  };
  const readTemplate = (isStart) => {
    const start = position;
    while (position < source.length) {
      const char = source[position];
      if (char === "\\") {
        position += 2;
        continue;
      }
      if (char === "`") {
        const text2 = source.slice(start, position);
        position += 1;
        if (isStart) push("string", text2);
        else push("value", "`");
        return;
      }
      if (char === "$" && source[position + 1] === "{") {
        position += 2;
        push("punct", "${");
        substitutions.push(depth);
        return;
      }
      position += 1;
    }
  };
  while (position < source.length) {
    const char = source.charAt(position);
    if (char === "\n") {
      startsLine = true;
      position += 1;
      continue;
    }
    if (char === " " || char === "	" || char === "\r") {
      position += 1;
      continue;
    }
    if (char === "/") {
      const next = source[position + 1];
      if (next === "/") {
        position = endOfLine(source, position);
        continue;
      }
      if (next === "*") {
        const close = source.indexOf("*/", position + 2);
        position = close < 0 ? source.length : close + 2;
        continue;
      }
      if (startsRegex(tokens.at(-1))) {
        position = endOfRegex(source, position);
        push("value", "/");
        continue;
      }
    }
    if (char === '"' || char === "'") {
      const end = endOfQuoted(source, position);
      const isClosed = source[end] === char;
      if (isClosed) push("string", source.slice(position + 1, end));
      position = isClosed ? end + 1 : end;
      continue;
    }
    if (char === "`") {
      position += 1;
      readTemplate(true);
      continue;
    }
    if (char === "}" && substitutions.at(-1) === depth) {
      substitutions.pop();
      position += 1;
      readTemplate(false);
      continue;
    }
    const word = matchAt(WORD, source, position);
    if (word) {
      push("word", word);
      position += word.length;
      continue;
    }
    const number = matchAt(NUMBER, source, position);
    if (number) {
      push("value", number);
      position += number.length;
      continue;
    }
    if (char === "}") depth = Math.max(0, depth - 1);
    push("punct", char);
    if (char === "{") depth += 1;
    position += 1;
  }
  return tokens;
}
function endOfLine(source, position) {
  const newline = source.indexOf("\n", position);
  return newline < 0 ? source.length : newline;
}
function endOfQuoted(source, open) {
  const quote = source[open];
  for (let position = open + 1; position < source.length; position += 1) {
    const char = source[position];
    if (char === "\\") position += 1;
    else if (char === quote || char === "\n") return position;
  }
  return source.length;
}
function startsRegex(previous) {
  if (!previous) return true;
  if (previous.kind === "word") return OPERATOR_WORDS.has(previous.text);
  return previous.kind === "punct" && !")]}<".includes(previous.text);
}
function isValueEnd(token) {
  return token !== void 0 && (token.kind !== "punct" || ")]}".includes(token.text));
}
function endOfRegex(source, open) {
  let inClass = false;
  for (let position = open + 1; position < source.length; position += 1) {
    const char = source[position];
    if (char === "\n") return position;
    if (char === "\\") position += 1;
    else if (char === "[") inClass = true;
    else if (char === "]") inClass = false;
    else if (char === "/" && !inClass) return position + 1;
  }
  return source.length;
}
function readScript(source) {
  const tokens = tokenize(source);
  const specifiers = /* @__PURE__ */ new Set();
  const exports = /* @__PURE__ */ new Set();
  const text2 = (index3) => {
    const token = tokens[index3];
    return token && token.kind !== "string" ? token.text : null;
  };
  const string = (index3) => {
    const token = tokens[index3];
    return token?.kind === "string" ? token.text : null;
  };
  const word = (index3) => {
    const token = tokens[index3];
    return token?.kind === "word" ? token.text : null;
  };
  const addSpecifier = (specifier) => {
    if (specifier) specifiers.add(specifier);
  };
  const addExport = (name) => {
    if (name) exports.add(name);
  };
  const readCall = (open) => {
    const after = text2(open + 2);
    if (text2(open) === "(" && (after === ")" || after === ",")) addSpecifier(string(open + 1));
  };
  const readImportClause = (start) => {
    let index3 = start;
    for (; index3 < tokens.length; index3 += 1) {
      const token = tokens[index3];
      if (!token) break;
      if (token.kind === "word") {
        if (token.text === "from" && string(index3 + 1) !== null) {
          addSpecifier(string(index3 + 1));
          return index3 + 2;
        }
        if (token.startsLine && (token.text === "import" || token.text === "export")) break;
      } else if (token.kind === "string" ? !["{", ","].includes(text2(index3 - 1) ?? "") : !"{},*".includes(token.text)) {
        break;
      }
    }
    return index3;
  };
  const readExportList = (open) => {
    let last = null;
    let index3 = open + 1;
    for (; index3 < tokens.length; index3 += 1) {
      const symbol = text2(index3);
      if (symbol === "," || symbol === "}") {
        addExport(last);
        last = null;
        if (symbol === "}") return index3 + 1;
      } else {
        last = word(index3) ?? string(index3);
        if (last === null) break;
      }
    }
    return index3;
  };
  const readObjectNames = (open, side) => {
    const inner = (tokens[open]?.depth ?? 0) + 1;
    let brackets = 0;
    for (let index3 = open + 1; index3 < tokens.length; index3 += 1) {
      const token = tokens[index3];
      if (!token || token.depth < inner) return;
      if (token.kind === "punct" && "([".includes(token.text)) brackets += 1;
      if (token.kind === "punct" && ")]".includes(token.text)) brackets -= 1;
      if (token.depth !== inner || brackets > 0 || token.kind !== "word") continue;
      const before = text2(index3 - 1);
      const after = text2(index3 + 1);
      const isKey = (before === "{" || before === ",") && (after === ":" || after === "," || after === "}" || after === "(");
      const isBinding = (before === "{" || before === "," || before === ":") && (after === "," || after === "}" || after === "=");
      if (side === "key" ? isKey : isBinding) addExport(token.text);
    }
  };
  const startsStatement = (index3) => {
    const previous = text2(index3 - 1);
    return (tokens[index3]?.startsLine ?? false) || previous === ";" || previous === "}";
  };
  const readVariables = (start) => {
    const depth = tokens[start]?.depth ?? 0;
    let brackets = 0;
    for (let index3 = start; index3 < tokens.length; index3 += 1) {
      const token = tokens[index3];
      const previous = tokens[index3 - 1];
      if (!token || token.depth < depth || text2(index3) === ";") return;
      if (index3 > start && token.depth === 0 && word(index3) === "export" && startsStatement(index3)) return;
      const isSymbol = token.kind === "punct";
      const separated = index3 === start || brackets === 0 && token.depth === depth && text2(index3 - 1) === ",";
      if (separated && isSymbol && token.text === "{") readObjectNames(index3, "binding");
      else if (index3 === start || separated && [":", "="].includes(text2(index3 + 1) ?? "")) addExport(word(index3));
      else if (brackets === 0 && token.depth === depth && token.startsLine && token.kind === "word" && isValueEnd(previous)) return;
      if (isSymbol && "([<".includes(token.text)) brackets += 1;
      if (isSymbol && (")]".includes(token.text) || token.text === ">" && text2(index3 - 1) !== "=")) brackets = Math.max(0, brackets - 1);
    }
  };
  const readDeclaration = (start) => {
    let index3 = start;
    while (["async", "declare", "abstract"].includes(word(index3) ?? "")) index3 += 1;
    const keyword = word(index3);
    if (keyword === "default") {
      addExport("default");
      return;
    }
    if (keyword === "const" && word(index3 + 1) === "enum") {
      addExport(word(index3 + 2));
      return;
    }
    if (keyword === "const" || keyword === "let" || keyword === "var") {
      readVariables(index3 + 1);
    } else if (keyword === "function") {
      addExport(word(text2(index3 + 1) === "*" ? index3 + 2 : index3 + 1));
    } else if (["class", "enum", "interface", "type", "namespace", "module"].includes(keyword ?? "")) {
      addExport(word(index3 + 1));
    }
  };
  const readExport = (index3) => {
    const start = word(index3 + 1) === "type" && ["{", "*"].includes(text2(index3 + 2) ?? "") ? index3 + 2 : index3 + 1;
    if (text2(start) === "{") {
      const end = readExportList(start);
      if (word(end) === "from") addSpecifier(string(end + 1));
      return end;
    }
    if (text2(start) === "*") {
      addExport(word(start + 1) === "as" ? word(start + 2) ?? string(start + 2) : EXPORT_ALL);
      return readImportClause(start);
    }
    readDeclaration(start);
    return index3 + 1;
  };
  const readCommonJsValue = (index3) => {
    const keyword = word(index3);
    if (text2(index3) === "{") readObjectNames(index3, "key");
    else if (keyword === "function" || keyword === "class") addExport(word(index3 + 1));
    else if (keyword && (text2(index3 + 1) === ";" || (tokens[index3 + 1]?.startsLine ?? true))) addExport(keyword);
  };
  let index2 = 0;
  while (index2 < tokens.length) {
    const token = tokens[index2];
    const previous = text2(index2 - 1);
    let next = index2 + 1;
    if (token?.kind === "word" && previous !== ".") {
      if (token.text === "import") {
        if (text2(index2 + 1) === "(") readCall(index2 + 1);
        else if (startsStatement(index2) && string(index2 + 1) !== null) addSpecifier(string(index2 + 1));
        else if (startsStatement(index2)) next = Math.max(next, readImportClause(index2 + 1));
      } else if (token.text === "require") {
        readCall(index2 + 1);
      } else if (token.depth === 0 && token.text === "export" && startsStatement(index2)) {
        next = Math.max(next, readExport(index2));
      } else if (token.depth === 0 && (token.text === "exports" || token.text === "module")) {
        const target = token.text === "exports" ? index2 : index2 + 2;
        if (token.text === "exports" || text2(index2 + 1) === "." && word(target) === "exports") {
          if (text2(target + 1) === "." && text2(target + 3) === "=") addExport(word(target + 2));
          else if (text2(target + 1) === "=" && target !== index2) readCommonJsValue(target + 2);
        }
      }
    }
    index2 = next;
  }
  return { specifiers: [...specifiers], exports: [...exports] };
}

// src/core/lang/python.ts
var WORD2 = /[\p{ID_Start}_][\p{ID_Continue}]*/uy;
var STRING_PREFIX = /^(?:[rbuft]|[rbft]{2})$/i;
function tokenize2(source) {
  const tokens = [];
  let position = 0;
  let lineStart = 0;
  let brackets = 0;
  while (position < source.length) {
    const char = source.charAt(position);
    const column = position - lineStart;
    if (char === "\n") {
      if (brackets === 0) tokens.push({ kind: "newline", text: "\n", column });
      position += 1;
      lineStart = position;
      continue;
    }
    if (char === "#") {
      const newline = source.indexOf("\n", position);
      position = newline < 0 ? source.length : newline;
      continue;
    }
    if (char === "\\") {
      const length = source[position + 1] === "\r" ? 3 : 2;
      position += length;
      if (source[position - 1] === "\n") lineStart = position;
      continue;
    }
    if (char === '"' || char === "'") {
      const { text: text2, end } = readString(source, position);
      tokens.push({ kind: "string", text: text2, column });
      position = end;
      continue;
    }
    WORD2.lastIndex = position;
    const word = WORD2.exec(source)?.[0];
    if (word) {
      position += word.length;
      const next = source[position];
      if (!((next === '"' || next === "'") && STRING_PREFIX.test(word))) tokens.push({ kind: "word", text: word, column });
      continue;
    }
    if (char.trim() !== "") {
      if ("([{".includes(char)) brackets += 1;
      if (")]}".includes(char)) brackets = Math.max(0, brackets - 1);
      tokens.push({ kind: "punct", text: char, column });
    }
    position += 1;
  }
  tokens.push({ kind: "newline", text: "\n", column: 0 });
  return tokens;
}
function readString(source, open) {
  const quote = source.charAt(open);
  const isTriple = source.startsWith(quote.repeat(3), open);
  const start = open + (isTriple ? 3 : 1);
  for (let position = start; position < source.length; position += 1) {
    const char = source[position];
    if (char === "\\") position += 1;
    else if (!isTriple && char === "\n") return { text: "", end: position };
    else if (char === quote && (!isTriple || source.startsWith(quote.repeat(3), position))) {
      return { text: source.slice(start, position), end: position + (isTriple ? 3 : 1) };
    }
  }
  return { text: "", end: source.length };
}
function readPython(source) {
  const tokens = tokenize2(source);
  const imports = [];
  const publicNames = /* @__PURE__ */ new Set();
  const reexports = /* @__PURE__ */ new Set();
  let declaredAll = null;
  let index2 = 0;
  const word = (at) => {
    const token = tokens[at];
    return token?.kind === "word" ? token.text : null;
  };
  const punct = (at) => {
    const token = tokens[at];
    return token?.kind === "punct" ? token.text : null;
  };
  const readDottedName = () => {
    const parts = [];
    for (let part = word(index2); part !== null; part = word(index2)) {
      parts.push(part);
      index2 += 1;
      if (punct(index2) !== ".") break;
      index2 += 1;
    }
    return parts;
  };
  const readAlias = () => {
    if (word(index2) !== "as") return null;
    index2 += 2;
    return word(index2 - 1);
  };
  const readImport = () => {
    index2 += 1;
    for (; ; ) {
      const module = readDottedName();
      if (module.length === 0) return;
      imports.push({ level: 0, module, names: null });
      readAlias();
      if (punct(index2) !== ",") return;
      index2 += 1;
    }
  };
  const readFrom = (isTopLevel) => {
    index2 += 1;
    let level = 0;
    for (; punct(index2) === "."; index2 += 1) level += 1;
    const module = word(index2) === "import" ? [] : readDottedName();
    if (word(index2) !== "import" || level === 0 && module.length === 0) return;
    index2 += 1;
    if (punct(index2) === "(") index2 += 1;
    const names = [];
    for (; ; ) {
      const name = punct(index2) === "*" ? "*" : word(index2);
      if (name === null) break;
      names.push(name);
      index2 += 1;
      if (readAlias() === name && isTopLevel) reexports.add(name);
      if (punct(index2) !== ",") break;
      index2 += 1;
    }
    imports.push({ level, module, names });
  };
  const readTopLevelName = () => {
    const first = word(index2);
    const keyword = first === "async" ? word(index2 + 1) : first;
    if (keyword === "def" || keyword === "class") {
      publicNames.add(word(index2 + (first === "async" ? 2 : 1)) ?? "_");
    } else if (first !== null && (punct(index2 + 1) === ":" || punct(index2 + 1) === "=" && punct(index2 + 2) !== "=")) {
      if (first === "__all__") declaredAll = readAll();
      else publicNames.add(first);
    }
  };
  const readAll = () => {
    const names = [];
    for (let at = index2 + 1; at < tokens.length; at += 1) {
      const token = tokens[at];
      if (!token || token.kind === "newline") break;
      if (token.kind === "string") names.push(token.text);
    }
    return names;
  };
  while (index2 < tokens.length) {
    const start = index2;
    const before = tokens[index2 - 1];
    const startsLine = !before || before.kind === "newline";
    const startsStatement = startsLine || before.text === ";" || before.text === ":";
    if (startsStatement) {
      const isTopLevel = startsLine && tokens[index2]?.column === 0;
      if (word(index2) === "import") readImport();
      else if (word(index2) === "from") readFrom(isTopLevel);
      else if (isTopLevel) readTopLevelName();
    }
    if (index2 === start) index2 += 1;
  }
  const exports = declaredAll ?? [...reexports, ...[...publicNames].filter((name) => !name.startsWith("_"))];
  return { imports, exports: [...new Set(exports)] };
}

// src/core/lang/resolvePython.ts
var INIT_FILES = ["__init__.py", "__init__.pyi"];
var MAX_NAMES = 1e3;
function join(directory, name) {
  return directory === "" ? name : `${directory}/${name}`;
}
function createPythonResolver(paths, files) {
  const isPackage = (directory) => INIT_FILES.some((init) => files.has(join(directory, init)));
  const packageRoots = /* @__PURE__ */ new Map();
  for (const path of paths) {
    if (baseName(path) !== "__init__.py") continue;
    const directory = directoryOf(path);
    const parent = directoryOf(directory);
    if (directory === "" || parent !== "" && isPackage(parent)) continue;
    const roots = packageRoots.get(baseName(directory));
    if (roots) roots.add(parent);
    else packageRoots.set(baseName(directory), /* @__PURE__ */ new Set([parent]));
  }
  const resolveModule = (path) => {
    const candidates = [...INIT_FILES.map((init) => join(path, init)), `${path}.py`, `${path}.pyi`];
    return candidates.find((candidate) => files.has(candidate)) ?? null;
  };
  const resolveFrom = (directory, { module, names }) => {
    const path = module.reduce(join, directory);
    const self = resolveModule(path);
    if (names === null) return self ? [self] : [];
    const found = /* @__PURE__ */ new Set();
    for (const name of names) {
      const target = (name === "*" ? null : resolveModule(join(path, name))) ?? self;
      if (target) found.add(target);
    }
    return [...found];
  };
  const searchRoots = (importer, topLevel) => {
    const roots = /* @__PURE__ */ new Set();
    const ownDirectory = directoryOf(importer);
    if (!isPackage(ownDirectory)) roots.add(ownDirectory);
    const known = packageRoots.get(topLevel) ?? /* @__PURE__ */ new Set();
    for (let ancestor = ownDirectory; ancestor !== ""; ancestor = directoryOf(ancestor)) {
      if (known.has(ancestor)) roots.add(ancestor);
    }
    roots.add("").add("src");
    const [onlyRoot, second] = known;
    if (onlyRoot !== void 0 && second === void 0) roots.add(onlyRoot);
    return roots;
  };
  return (importer, { level: dots, module, names }) => {
    if (module.length > MAX_PATH_DEPTH || module.join("/").length > MAX_PATH_LENGTH) return [];
    const statement = { level: dots, module, names: names && [...new Set(names)].filter((name) => name.length <= MAX_PATH_LENGTH).slice(0, MAX_NAMES) };
    if (dots === 0) {
      for (const root of searchRoots(importer, module[0] ?? "")) {
        const found = resolveFrom(root, statement);
        if (found.length > 0) return found;
      }
      return [];
    }
    let directory = directoryOf(importer);
    for (let level = 1; level < dots; level += 1) {
      if (directory === "") return [];
      directory = directoryOf(directory);
    }
    return resolveFrom(directory, statement);
  };
}

// src/core/json.ts
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isCount(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function parseJson(text2) {
  try {
    return JSON.parse(text2);
  } catch {
    return void 0;
  }
}
function parseJsonWithComments(text2) {
  const output = [];
  let trailingComma = -1;
  let position = 0;
  while (position < text2.length) {
    const char = text2.charAt(position);
    if (char === "/" && text2[position + 1] === "/") {
      const newline = text2.indexOf("\n", position);
      position = newline < 0 ? text2.length : newline;
      continue;
    }
    if (char === "/" && text2[position + 1] === "*") {
      const close = text2.indexOf("*/", position + 2);
      position = close < 0 ? text2.length : close + 2;
      continue;
    }
    let end = position + 1;
    if (char === '"') {
      while (end < text2.length && text2[end] !== '"') end += text2[end] === "\\" ? 2 : 1;
      end += 1;
    }
    if ((char === "}" || char === "]") && trailingComma >= 0) output[trailingComma] = "";
    if (char === ",") trailingComma = output.length;
    else if (char.trim() !== "") trailingComma = -1;
    output.push(text2.slice(position, end));
    position = end;
  }
  return parseJson(output.join(""));
}

// src/core/text.ts
function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count.toLocaleString("en-US")} ${count === 1 ? singular : pluralForm}`;
}
function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// src/core/lang/resolveScript.ts
var EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".d.ts", ".js", ".jsx", ".mjs", ".cjs", ".json", ".vue", ".svelte"];
var SOURCE_EXTENSIONS = [
  [".js", [".ts", ".tsx", ".d.ts", ".jsx"]],
  [".jsx", [".tsx"]],
  [".mjs", [".mts", ".d.mts"]],
  [".cjs", [".cts", ".d.cts"]]
];
var ROOT_CONFIGS = ["tsconfig.json", "tsconfig.base.json", "jsconfig.json"];
var BUILD_DIRECTORY = /^(?:dist|lib|build|esm|cjs|out)(?:\/(?:esm|cjs|types))?\//;
var SAMPLE_DIRECTORY = /(?:^|\/)(?:examples?|demos?|fixtures|__fixtures__|templates)\//i;
var MAX_ALIASES = 200;
function isScriptConfig(path) {
  if (ROOT_CONFIGS.includes(path)) return true;
  return baseName(path) === "package.json" && !isIncidental(path) && !isTest(path) && !SAMPLE_DIRECTORY.test(path);
}
function joinPath(directory, relative) {
  const parts = directory === "" ? [] : directory.split("/");
  for (const part of relative.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.pop() === void 0) return null;
    } else {
      parts.push(part);
    }
  }
  return parts.join("/");
}
function readPathConfig(sources) {
  for (const file of ROOT_CONFIGS) {
    const config = parseJsonWithComments(sources.get(file) ?? "");
    const options = isObject(config) ? config["compilerOptions"] : null;
    if (!isObject(options)) continue;
    const { baseUrl, paths } = options;
    if (typeof baseUrl !== "string" && !isObject(paths)) continue;
    const base = typeof baseUrl === "string" ? joinPath("", baseUrl) : null;
    return { baseUrl: base, aliases: isObject(paths) ? readAliases(paths, base ?? "") : [] };
  }
  return { baseUrl: null, aliases: [] };
}
function readAliases(paths, base) {
  const aliases = [];
  for (const [pattern, targets] of Object.entries(paths).slice(0, MAX_ALIASES)) {
    if (!Array.isArray(targets)) continue;
    const [prefix = "", suffix, ...rest] = pattern.split("*");
    if (rest.length > 0) continue;
    aliases.push({
      prefix,
      suffix: suffix ?? "",
      hasWildcard: suffix !== void 0,
      targets: targets.filter((target) => typeof target === "string").slice(0, 10).flatMap((target) => joinPath(base, target) ?? [])
    });
  }
  return aliases.sort((a, b) => Number(a.hasWildcard) - Number(b.hasWildcard) || b.prefix.length - a.prefix.length);
}
function readWorkspacePackages(sources) {
  const packages = /* @__PURE__ */ new Map();
  const ambiguous = /* @__PURE__ */ new Set();
  const manifests = [...sources.keys()].filter((path) => baseName(path) === "package.json" && isScriptConfig(path)).sort(compareText);
  for (const path of manifests) {
    const manifest = parseJson(sources.get(path) ?? "");
    if (!isObject(manifest) || typeof manifest["name"] !== "string") continue;
    if (packages.has(manifest["name"])) ambiguous.add(manifest["name"]);
    packages.set(manifest["name"], { directory: directoryOf(path), manifest });
  }
  for (const name of ambiguous) packages.delete(name);
  return packages;
}
function exportTargets(value, depth = 0) {
  if (typeof value === "string") return [value];
  if (depth > 4 || !isObject(value)) return [];
  return Object.values(value).slice(0, 10).flatMap((nested) => exportTargets(nested, depth + 1)).slice(0, 10);
}
function packageCandidates(manifest, subpath) {
  const { exports, main, module, source, types } = manifest;
  const key = subpath === "" ? "." : `./${subpath}`;
  const declared = isObject(exports) && key in exports ? exportTargets(exports[key]) : [];
  if (subpath !== "") return [...withSource(declared), subpath, `src/${subpath}`];
  const isConditions = isObject(exports) && !Object.keys(exports).some((name) => name.startsWith("."));
  if (typeof exports === "string" || isConditions) declared.push(...exportTargets(exports));
  const legacy = [source, module, main, types].filter((value) => typeof value === "string");
  return [...withSource([...declared, ...legacy]), "src/index", "index"];
}
function withSource(paths) {
  return paths.flatMap((path) => {
    const relative = path.replace(/^\.\//, "");
    return BUILD_DIRECTORY.test(relative) ? [relative, relative.replace(BUILD_DIRECTORY, "src/")] : [relative];
  });
}
function splitPackageName(specifier) {
  const parts = specifier.split("/");
  const length = specifier.startsWith("@") ? 2 : 1;
  return { name: parts.slice(0, length).join("/"), subpath: parts.slice(length).join("/") };
}
function createScriptResolver(paths, sources) {
  const { baseUrl, aliases } = readPathConfig(sources);
  const packages = readWorkspacePackages(sources);
  const resolveFile = (path) => {
    if (paths.has(path)) return path;
    for (const [compiled, replacements] of SOURCE_EXTENSIONS) {
      if (!path.endsWith(compiled)) continue;
      const stem = path.slice(0, -compiled.length);
      const match = replacements.find((extension2) => paths.has(stem + extension2));
      if (match) return stem + match;
    }
    const extension = EXTENSIONS.find((candidate) => paths.has(path + candidate));
    return extension ? path + extension : null;
  };
  const resolveIndex = (directory) => {
    const stem = directory === "" ? "index" : `${directory}/index`;
    const extension = EXTENSIONS.find((candidate) => paths.has(stem + candidate));
    return extension ? stem + extension : null;
  };
  const resolvePath = (path) => path === null ? null : (path === "" ? null : resolveFile(path)) ?? resolveIndex(path);
  const resolveRelative = (importer, specifier) => {
    const path = joinPath(directoryOf(importer), specifier);
    return /(?:^|\/)\.{0,2}$/.test(specifier) ? path === null ? null : resolveIndex(path) : resolvePath(path);
  };
  const resolveAlias = (specifier) => {
    const alias = aliases.find(({ prefix, suffix, hasWildcard }) => hasWildcard ? specifier.length >= prefix.length + suffix.length && specifier.startsWith(prefix) && specifier.endsWith(suffix) : specifier === prefix);
    if (!alias) return null;
    const wildcard = specifier.slice(alias.prefix.length, specifier.length - alias.suffix.length);
    for (const target of alias.targets) {
      const resolved = resolvePath(joinPath("", target.replace("*", () => wildcard)));
      if (resolved) return resolved;
    }
    return null;
  };
  const resolvePackage = (specifier) => {
    const { name, subpath } = splitPackageName(specifier);
    const workspacePackage = packages.get(name);
    if (!workspacePackage) return null;
    for (const candidate of packageCandidates(workspacePackage.manifest, subpath)) {
      const resolved = resolvePath(joinPath(workspacePackage.directory, candidate));
      if (resolved) return resolved;
    }
    return null;
  };
  const bareCache = /* @__PURE__ */ new Map();
  const resolveBare = (specifier) => {
    const cached = bareCache.get(specifier);
    if (cached !== void 0) return cached;
    const resolved = resolveAlias(specifier) ?? (baseUrl === null ? null : resolvePath(joinPath(baseUrl, specifier))) ?? resolvePackage(specifier);
    bareCache.set(specifier, resolved);
    return resolved;
  };
  const resolveSpecifier = (importer, specifier) => {
    if (/^\.{1,2}(?:\/|$)/.test(specifier)) return resolveRelative(importer, specifier);
    if (specifier.startsWith("/") || /^[a-z]+:/i.test(specifier)) return null;
    return resolveBare(specifier);
  };
  return (importer, specifier) => {
    const resolved = resolveSpecifier(importer, specifier);
    if (resolved) return resolved;
    const query = specifier.indexOf("?");
    return query > 0 ? resolveSpecifier(importer, specifier.slice(0, query)) : null;
  };
}

// src/core/types.ts
var MAX_EXPORTS = 40;
var MAX_EXPORT_LENGTH = 100;
var RepoCityError = class extends Error {
  code;
  /** For rate-limited: when the limit resets. */
  retryAt;
  constructor(code, message, retryAt = null) {
    super(message);
    this.name = "RepoCityError";
    this.code = code;
    this.retryAt = retryAt;
  }
};

// src/core/dependencies.ts
var MAX_IMPORTS_PER_FILE = 1e3;
var MAX_LOOKUPS = 1e7;
var MAX_EDGES = 1e5;
function createReader({ paths, sources }) {
  let lookups = 0;
  const files = {
    has(path) {
      lookups += 1;
      return lookups <= MAX_LOOKUPS && paths.has(path);
    }
  };
  const resolveScript = createScriptResolver(files, sources);
  const resolvePython = createPythonResolver(paths, files);
  return {
    isExhausted: () => lookups > MAX_LOOKUPS,
    read(path, source) {
      if (isPython(path)) {
        const { imports, exports: exports2 } = readPython(source);
        return { exports: exports2, targets: imports.slice(0, MAX_IMPORTS_PER_FILE).flatMap((statement) => resolvePython(path, statement)) };
      }
      const { specifiers, exports } = readScript(source);
      const usable = specifiers.filter((specifier) => specifier.length <= MAX_PATH_LENGTH).slice(0, MAX_IMPORTS_PER_FILE);
      return { exports, targets: usable.flatMap((specifier) => resolveScript(path, specifier) ?? []) };
    }
  };
}
function capExports(names) {
  const usable = names.filter((name) => name.length <= MAX_EXPORT_LENGTH && name !== EXPORT_ALL);
  return (names.includes(EXPORT_ALL) ? [EXPORT_ALL, ...usable] : usable).slice(0, MAX_EXPORTS);
}
function extractDependencies(input2) {
  const reader = createReader(input2);
  const edges = [];
  const exports = /* @__PURE__ */ new Map();
  const readable = [...input2.sources].filter(([path]) => hasReadableImports(path)).sort(([a], [b]) => compareText(a, b));
  for (const [index2, [path, source]] of readable.entries()) {
    const module = reader.read(path, source);
    const targets = new Set(module.targets);
    targets.delete(path);
    if (reader.isExhausted() || edges.length + targets.size > MAX_EDGES) {
      return { edges, exports, skipped: new Set(readable.slice(index2).map(([skipped]) => skipped)) };
    }
    for (const to of [...targets].sort(compareText)) edges.push({ from: path, to });
    exports.set(path, capExports(module.exports));
  }
  return { edges, exports, skipped: /* @__PURE__ */ new Set() };
}

// src/core/layout.ts
var MAX_CITY_FILES = 2500;
var MAX_DISTRICTS = 2 * MAX_CITY_FILES;
function selectCityFiles(files, limit = MAX_CITY_FILES) {
  const byPath2 = (a, b) => compareText(a.path, b.path);
  if (files.length <= limit) return [...files].sort(byPath2);
  const rank = (path) => {
    if (isIncidental(path)) return 3;
    if (hasReadableImports(path)) return 0;
    return isCode(path) ? 1 : 2;
  };
  return files.map((file) => ({ file, rank: rank(file.path) })).sort((a, b) => a.rank - b.rank || b.file.size - a.file.size || byPath2(a.file, b.file)).slice(0, limit).map(({ file }) => file).sort(byPath2);
}

// src/core/assemble.ts
var MAX_SOURCE_BYTES = 3e5;
var MAX_CONFIG_FILES = 40;
function selectSources(entries, changes, limit) {
  const readable = entries.filter(({ path, size }) => size > 0 && size <= MAX_SOURCE_BYTES && isRepoPath(path));
  const depthOf = (path) => path.split("/").length;
  const configs = readable.filter(({ path }) => isScriptConfig(path)).sort((a, b) => depthOf(a.path) - depthOf(b.path) || compareText(a.path, b.path)).slice(0, MAX_CONFIG_FILES);
  const rank = (path) => isIncidental(path) ? 3 : isTest(path) ? 2 : isSupport(path) ? 1 : 0;
  const code = selectCityFiles(readable).filter(({ path }) => hasReadableImports(path)).map((entry) => ({ entry, rank: rank(entry.path), changes: changes.get(entry.path) ?? 0 })).sort((a, b) => a.rank - b.rank || b.changes - a.changes || b.entry.size - a.entry.size || compareText(a.entry.path, b.entry.path)).map(({ entry }) => entry);
  return [...configs, ...code].slice(0, limit);
}
function countLines(source) {
  return source.split("\n").length - (source === "" || source.endsWith("\n") ? 1 : 0);
}
function assembleCity(input2) {
  const entries = input2.entries.filter(({ path }) => isRepoPath(path));
  const kept = selectCityFiles(entries);
  const sources = new Map(input2.sources);
  for (const { path, size } of entries) if (size === 0) sources.set(path, "");
  const keptPaths = new Set(kept.map(({ path }) => path));
  const { edges, exports, skipped } = extractDependencies({ paths: new Set(entries.map(({ path }) => path)), sources });
  const files = kept.map(({ path, size }) => {
    const source = skipped.has(path) ? void 0 : sources.get(path);
    const addedOn = input2.firstDays?.get(path);
    return {
      path,
      size,
      language: languageOf(path),
      changes: input2.changes.get(path) ?? 0,
      lines: source === void 0 ? null : countLines(source),
      ...addedOn === void 0 ? {} : { addedOn },
      exports: exports.get(path) ?? []
    };
  });
  const readable = files.filter(({ path }) => hasReadableImports(path));
  return {
    schemaVersion: 1,
    meta: input2.meta,
    files,
    edges: edges.filter(({ from, to }) => keptPaths.has(from) && keptPaths.has(to)),
    coverage: {
      treeTruncated: input2.treeTruncated,
      filesOmitted: input2.entries.length - files.length,
      sourceFiles: readable.length,
      sourceFilesAnalysed: readable.filter(({ lines }) => lines !== null).length,
      commitsSampled: input2.commitsSampled
    }
  };
}

// src/core/parseInput.ts
var OWNER = /^[a-z\d](?:-?[a-z\d]){0,38}$/i;
var REPO_NAME = /^[\w.-]{1,100}$/;
var COMMIT_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
var PULL_NUMBER = /^[1-9]\d{0,8}$/;
var RESERVED_OWNERS = /* @__PURE__ */ new Set([
  "about",
  "apps",
  "collections",
  "explore",
  "features",
  "login",
  "marketplace",
  "notifications",
  "orgs",
  "search",
  "settings",
  "sponsors",
  "topics",
  "trending",
  "users"
]);
function isRepoRef({ owner, name }) {
  return OWNER.test(owner) && owner.length <= 39 && !RESERVED_OWNERS.has(owner.toLowerCase()) && REPO_NAME.test(name) && name !== "." && name !== ".." && !/\.git$/i.test(name);
}
function isCommitSha(value) {
  return COMMIT_SHA.test(value);
}
function isPullNumber(value) {
  return PULL_NUMBER.test(String(value));
}

// src/core/github/client.ts
var GitHubServerError = class extends RepoCityError {
  constructor(status) {
    super("network", `GitHub answered with status ${status}. Try again in a moment.`);
    this.name = "GitHubServerError";
  }
};
var API_ORIGIN = "https://api.github.com";
var RAW_ORIGIN = "https://raw.githubusercontent.com";
var TIMEOUT_MS = 3e4;
var MAX_JSON_BYTES = 4e7;
var MAX_ERROR_BYTES = 2e4;
function buildUrl(origin, segments, query = {}) {
  const path = segments.map((segment) => encodeURIComponent(segment)).join("/");
  const search = Object.entries(query).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
  return `${origin}/${path}${search ? `?${search}` : ""}`;
}
async function readText(response, maxBytes) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text2 = "";
  let length = 0;
  for (; ; ) {
    const { done, value } = await reader.read();
    if (done) return text2 + decoder.decode();
    length += value.byteLength;
    if (length > maxBytes) {
      await reader.cancel();
      return null;
    }
    text2 += decoder.decode(value, { stream: true });
  }
}
function readCount(value) {
  return value !== null && /^\d{1,12}$/.test(value) ? Number(value) : null;
}
function retryTime(headers) {
  const seconds = readCount(headers.get("retry-after"));
  if (seconds !== null) return new Date(Date.now() + seconds * 1e3);
  const reset = readCount(headers.get("x-ratelimit-reset"));
  return reset === null ? null : new Date(reset * 1e3);
}
async function toError(response, hasToken) {
  const { status, headers } = response;
  if (status === 401) return new RepoCityError("unauthorized", "GitHub did not accept the token. It may have expired or been revoked.");
  if (status === 404 || status === 451) {
    return new RepoCityError("not-found", "GitHub has no public repository or pull request at that address.");
  }
  if (status === 409) return new RepoCityError("empty-repository", "This repository has no commits yet.");
  if (status === 403 || status === 429) {
    const json = parseJson(await readText(response, MAX_ERROR_BYTES).catch(() => null) ?? "");
    const message = isObject(json) && typeof json["message"] === "string" ? json["message"] : "";
    const isRateLimit = status === 429 || headers.has("retry-after") || headers.get("x-ratelimit-remaining") === "0" || /rate limit/i.test(message);
    if (isRateLimit) {
      const advice = hasToken ? "" : " Adding a token raises the limit.";
      return new RepoCityError("rate-limited", `GitHub's request limit has been reached.${advice}`, retryTime(headers));
    }
    return new RepoCityError("unauthorized", "GitHub refused access to this repository.");
  }
  return new GitHubServerError(status);
}
function createClient({ token: rawToken, signal: signal2, fetch: fetchOption }) {
  const token = rawToken?.trim() ?? "";
  if (!/^[\w.-]{0,4096}$/.test(token)) {
    throw new RepoCityError("unauthorized", "The token contains characters that GitHub tokens never have.");
  }
  const doFetch = fetchOption ?? globalThis.fetch.bind(globalThis);
  let remaining = null;
  const request2 = async (url, headers, read) => {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    try {
      signal2?.throwIfAborted();
      const response = await doFetch(url, {
        headers,
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: signal2 ? AbortSignal.any([signal2, timeout]) : timeout
      });
      return await read(response);
    } catch (error) {
      if (signal2?.aborted) throw new RepoCityError("aborted", "Loading was cancelled.");
      if (error instanceof RepoCityError) throw error;
      throw new RepoCityError("network", timeout.aborted ? "GitHub took too long to answer." : "Could not reach GitHub. Check the connection and try again.");
    }
  };
  return {
    remainingRequests: () => remaining,
    getJson(segments, query) {
      const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
      if (token) headers["Authorization"] = `Bearer ${token}`;
      return request2(buildUrl(API_ORIGIN, segments, query), headers, async (response) => {
        remaining = readCount(response.headers.get("x-ratelimit-remaining")) ?? remaining;
        if (!response.ok) throw await toError(response, token !== "");
        const json = parseJson(await readText(response, MAX_JSON_BYTES) ?? "");
        if (json === void 0) throw new RepoCityError("bad-response", "GitHub sent a response that could not be read.");
        return json;
      });
    },
    getRawFile(owner, name, sha, path, maxBytes) {
      const url = buildUrl(RAW_ORIGIN, [owner, name, sha, ...path.split("/")]);
      return request2(url, {}, async (response) => {
        if (response.status === 404) return null;
        if (!response.ok) throw await toError(response, false);
        const text2 = await readText(response, maxBytes);
        return text2?.includes("\0") ? null : text2;
      });
    }
  };
}

// src/core/github/pool.ts
async function runPool(items, limit, work) {
  let next = 0;
  let stopped = false;
  const worker = async () => {
    while (!stopped && next < items.length) {
      const item = items[next];
      next += 1;
      try {
        if (!await work(item)) stopped = true;
      } catch (error) {
        stopped = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

// src/core/github/load.ts
var COMMIT_SAMPLE = 8;
var COMMIT_SAMPLE_WITH_TOKEN = 30;
var REMAINING_SHARE = 6;
var MAX_SOURCE_FILES = 400;
var MAX_TOTAL_SOURCE_BYTES = 2e7;
var MAX_TREE_ENTRIES = 2e5;
var CONCURRENCY = 8;
var PULL_PAGE_SIZE = 100;
var MAX_PULL_PAGES = 10;
var MAX_PULL_PATH_LENGTH = 4096;
function badResponse(what) {
  return new RepoCityError("bad-response", `GitHub sent an unexpected answer for the ${what}.`);
}
function text(value, maxLength) {
  return typeof value === "string" ? replaceLoneSurrogates(value.slice(0, maxLength)) : null;
}
function checkRef(ref) {
  if (!isRepoRef(ref)) throw new RepoCityError("invalid-input", "That is not a valid GitHub repository name.");
}
async function fetchRepository(client, { owner, name }) {
  const json = await client.getJson(["repos", owner, name]);
  if (!isObject(json) || !isObject(json["owner"])) throw badResponse("repository");
  const ref = { owner: text(json["owner"]["login"], 100) ?? "", name: text(json["name"], 200) ?? "" };
  const defaultBranch = text(json["default_branch"], 255);
  if (!isRepoRef(ref) || !defaultBranch) throw badResponse("repository");
  if (json["private"] === true) throw new RepoCityError("unauthorized", "RepoCity only reads public repositories.");
  return {
    ref,
    defaultBranch,
    description: text(json["description"], 1e3)
  };
}
async function fetchCommits(client, { ref, defaultBranch }, limit) {
  const json = await client.getJson(["repos", ref.owner, ref.name, "commits"], { sha: defaultBranch, per_page: limit });
  if (!Array.isArray(json)) throw badResponse("commit list");
  const commits = json.slice(0, limit).flatMap((commit) => {
    if (!isObject(commit) || typeof commit["sha"] !== "string" || !isCommitSha(commit["sha"])) return [];
    return [{ sha: commit["sha"], isMerge: Array.isArray(commit["parents"]) && commit["parents"].length > 1 }];
  });
  if (json.length === 0) throw new RepoCityError("empty-repository", "This repository has no commits yet.");
  const [head] = commits;
  if (!head) throw badResponse("commit list");
  return { head: head.sha, commits };
}
function readTreeEntry(value) {
  if (!isObject(value) || value["type"] !== "blob" || value["mode"] !== "100644" && value["mode"] !== "100755") return [];
  const { path, size } = value;
  return typeof path === "string" && isCount(size) ? [{ path, size }] : [];
}
async function fetchTree(client, { owner, name }, sha) {
  const json = await client.getJson(["repos", owner, name, "git", "trees", sha], { recursive: 1 });
  if (!isObject(json) || !Array.isArray(json["tree"])) throw badResponse("file list");
  const unique = new Map(json["tree"].slice(0, MAX_TREE_ENTRIES).flatMap(readTreeEntry).map((entry) => [entry.path, entry]));
  if (unique.size === 0) throw new RepoCityError("empty-repository", "This repository has no files.");
  return { entries: [...unique.values()], truncated: json["truncated"] === true || json["tree"].length > MAX_TREE_ENTRIES };
}
async function fetchEach(stage, items, report2, fetchOne) {
  let done = 0;
  report2(stage, 0, items.length);
  await runPool(items, CONCURRENCY, async (item) => {
    try {
      await fetchOne(item);
    } catch (error) {
      if (!(error instanceof RepoCityError) || error.code === "aborted") throw error;
      if (error.code === "rate-limited") return false;
    }
    done += 1;
    report2(stage, done, items.length);
    return true;
  });
}
async function sampleChanges(client, { owner, name }, commits, sampleSize, report2) {
  const affordable = Math.min(sampleSize, Math.floor((client.remainingRequests() ?? Infinity) / REMAINING_SHARE));
  const sample = commits.filter(({ isMerge }) => !isMerge).slice(0, affordable);
  const changes = /* @__PURE__ */ new Map();
  let commitsSampled = 0;
  await fetchEach("history", sample, report2, async ({ sha }) => {
    const json = await client.getJson(["repos", owner, name, "commits", sha]);
    if (!isObject(json) || !Array.isArray(json["files"])) return;
    const paths = new Set(json["files"].map((file) => isObject(file) ? file["filename"] : null));
    for (const path of paths) if (typeof path === "string") changes.set(path, (changes.get(path) ?? 0) + 1);
    commitsSampled += 1;
  });
  return { changes, commitsSampled };
}
async function fetchSources(client, { owner, name }, sha, wanted, report2) {
  let budget = MAX_TOTAL_SOURCE_BYTES;
  const affordable = wanted.filter(({ size }) => (budget -= size) >= 0);
  const sources = /* @__PURE__ */ new Map();
  await fetchEach("sources", affordable, report2, async ({ path }) => {
    const source = await client.getRawFile(owner, name, sha, path, MAX_SOURCE_BYTES);
    if (source !== null) sources.set(path, source);
  });
  return sources;
}
async function loadRepository(ref, options = {}) {
  checkRef(ref);
  const client = createClient(options);
  const report2 = (stage, done, total) => options.onProgress?.({ stage, done, total });
  const fullSample = options.token?.trim() ? COMMIT_SAMPLE_WITH_TOKEN : COMMIT_SAMPLE;
  const sampleSize = options.history === false ? 0 : fullSample;
  report2("repository", 0, 1);
  const repository = await fetchRepository(client, ref);
  const { head, commits } = await fetchCommits(client, repository, sampleSize === 0 ? 1 : 100);
  report2("repository", 1, 1);
  report2("tree", 0, 1);
  const { entries, truncated } = await fetchTree(client, repository.ref, head);
  report2("tree", 1, 1);
  const { changes, commitsSampled } = await sampleChanges(client, repository.ref, commits, sampleSize, report2);
  const sources = await fetchSources(client, repository.ref, head, selectSources(entries, changes, MAX_SOURCE_FILES), report2);
  report2("graph", 0, 1);
  const city = assembleCity({
    meta: {
      ...repository.ref,
      description: repository.description,
      defaultBranch: repository.defaultBranch,
      commitSha: head,
      source: "live",
      fetchedAt: (/* @__PURE__ */ new Date()).toISOString()
    },
    entries,
    treeTruncated: truncated,
    sources,
    changes,
    commitsSampled
  });
  report2("graph", 1, 1);
  return city;
}
var PULL_STATUSES = ["added", "modified", "removed", "renamed"];
function pullPath(value) {
  return value.length > MAX_PULL_PATH_LENGTH ? `${text(value, MAX_PULL_PATH_LENGTH) ?? ""}\u2026 (shortened)` : replaceLoneSurrogates(value);
}
function readPullFile(value) {
  if (!isObject(value) || typeof value["filename"] !== "string") throw badResponse("changed files");
  const { filename, previous_filename: previousPath, additions, deletions } = value;
  const status = PULL_STATUSES.find((known) => known === value["status"]) ?? "other";
  return {
    path: pullPath(filename),
    status,
    additions: isCount(additions) ? additions : 0,
    deletions: isCount(deletions) ? deletions : 0,
    ...status === "renamed" && typeof previousPath === "string" ? { previousPath: pullPath(previousPath) } : {}
  };
}
async function fetchPullFiles(client, { owner, name }, number, expected) {
  const files = [];
  const pages = Math.min(MAX_PULL_PAGES, Math.ceil(expected / PULL_PAGE_SIZE));
  for (let page = 1; page <= pages; page += 1) {
    try {
      const json = await client.getJson(["repos", owner, name, "pulls", number, "files"], { per_page: PULL_PAGE_SIZE, page });
      if (!Array.isArray(json)) throw badResponse("changed files");
      files.push(...json.slice(0, PULL_PAGE_SIZE).map(readPullFile));
    } catch (error) {
      if (page > 1 && error instanceof RepoCityError && error.code === "rate-limited") break;
      throw error;
    }
  }
  return files;
}
async function loadPullRequest(ref, number, options = {}) {
  checkRef(ref);
  if (!isPullNumber(number)) throw new RepoCityError("invalid-input", "That is not a valid pull request number.");
  const client = createClient(options);
  const json = await client.getJson(["repos", ref.owner, ref.name, "pulls", number]);
  if (!isObject(json) || json["number"] !== number || typeof json["title"] !== "string" || !isCount(json["changed_files"])) {
    throw badResponse("pull request");
  }
  const expected = json["changed_files"];
  const files = await fetchPullFiles(client, ref, number, expected);
  return {
    number,
    title: text(json["title"], 500) ?? "",
    body: text(json["body"], 65536) ?? "",
    // GitHub shows pull requests from deleted accounts as "ghost".
    author: (isObject(json["user"]) ? text(json["user"]["login"], 100) : null) ?? "ghost",
    draft: json["draft"] === true,
    files,
    filesTruncated: expected > files.length
  };
}

// src/core/graph.ts
function index(edges, key, value) {
  const sets = /* @__PURE__ */ new Map();
  for (const edge of edges) {
    if (edge.from === edge.to) continue;
    const existing = sets.get(edge[key]);
    if (existing) existing.add(edge[value]);
    else sets.set(edge[key], /* @__PURE__ */ new Set([edge[value]]));
  }
  return new Map([...sets].map(([path, neighbours]) => [path, [...neighbours].sort(compareText)]));
}
function walk(starts, next) {
  const seen = new Set(starts);
  const queue = [...seen].map((path) => ({ path, distance: 0 }));
  const startCount = queue.length;
  for (const { path, distance } of queue) {
    for (const neighbour of next(path)) {
      if (seen.has(neighbour)) continue;
      seen.add(neighbour);
      queue.push({ path: neighbour, distance: distance + 1 });
    }
  }
  return queue.slice(startCount);
}
function createGraph(edges) {
  const imports = index(edges, "from", "to");
  const importers = index(edges, "to", "from");
  const importedBy = (path) => importers.get(path) ?? [];
  return {
    importsOf: (path) => imports.get(path) ?? [],
    importedBy,
    dependents: (paths) => walk(paths, importedBy)
  };
}

// src/core/pr/dependencies.ts
var named = (...names) => (name) => names.includes(name);
var ECOSYSTEMS = [
  {
    lockfiles: ["package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml", "bun.lock", "bun.lockb"],
    isManifest: named("package.json", "pnpm-workspace.yaml")
  },
  { lockfiles: ["Cargo.lock"], isManifest: named("Cargo.toml") },
  { lockfiles: ["go.sum", "go.work.sum"], isManifest: named("go.mod", "go.work") },
  { lockfiles: ["poetry.lock", "uv.lock", "pdm.lock"], isManifest: named("pyproject.toml") },
  { lockfiles: ["Pipfile.lock"], isManifest: named("Pipfile") },
  { lockfiles: ["Gemfile.lock"], isManifest: (name) => name === "Gemfile" || name.endsWith(".gemspec") },
  { lockfiles: ["composer.lock"], isManifest: named("composer.json") },
  { lockfiles: ["mix.lock"], isManifest: named("mix.exs") },
  { lockfiles: ["pubspec.lock"], isManifest: named("pubspec.yaml") },
  { lockfiles: ["Podfile.lock"], isManifest: named("Podfile") },
  { lockfiles: ["flake.lock"], isManifest: named("flake.nix") },
  {
    lockfiles: ["packages.lock.json"],
    isManifest: (name) => /\.(cs|fs|vb)proj$/.test(name) || name === "Directory.Packages.props"
  },
  {
    lockfiles: ["gradle.lockfile"],
    isManifest: named("build.gradle", "build.gradle.kts", "libs.versions.toml")
  },
  { lockfiles: [".terraform.lock.hcl"], isManifest: (name) => name.endsWith(".tf") }
];
var OTHER_MANIFESTS = /^(requirements[\w.-]*\.(txt|in)|pom\.xml|setup\.cfg|environment\.ya?ml|deno\.jsonc?)$/;
function ecosystemOfLockfile(path) {
  const name = baseName(path);
  return ECOSYSTEMS.find((ecosystem) => ecosystem.lockfiles.includes(name));
}
function isLockfile(path) {
  return baseName(path) === "deno.lock" || ecosystemOfLockfile(path) !== void 0;
}
function isManifest(path) {
  const name = baseName(path);
  if (name.endsWith(".tf")) return false;
  return OTHER_MANIFESTS.test(name) || ECOSYSTEMS.some((ecosystem) => ecosystem.isManifest(name));
}
function lockfilesWithoutManifest(paths) {
  const names = paths.map(baseName);
  return paths.filter((path) => {
    const ecosystem = ecosystemOfLockfile(path);
    return ecosystem !== void 0 && !names.some((name) => ecosystem.isManifest(name));
  });
}

// src/core/pr/description.ts
var MAX_BODY_CHARS = 2e4;
var LONG_PROSE_CHARS = 200;
var NON_LATIN_SHARE = 0.3;
var REASON = /\b(because|since|so that|so we|so you|in order to|due to|caus(e|es|ed|ing)|reason|motivation|why|avoid(s|ing)?|prevent(s|ing)?|fix(es|ed|ing)?|clos(e|es|ed)|resolv(e|es|ed)|address(es|ed)?|bug|issue|problem|regression|crash(es|ed|ing)?|fail(s|ed|ing|ure)?|broken|wrong|incorrect(ly)?|missing|currently|previously|used to|no longer|instead of|otherwise|need(s|ed)?|allow(s|ing)?|enabl(e|es|ing)|support(s|ing)?|ensur(e|es|ing)|make(s)? (it|sure)|lets?|requested|follow[- ]?up|deprecated|unused|slow(er)?|faster|when(ever)?)\b|#\d+|\bGH-\d+|https?:\/\//i;
var PROMPT = new RegExp([
  String.raw`^please (describe|explain|include|provide|add|make sure|ensure|check|read|fill|delete|remove)\b`,
  String.raw`^(briefly |clearly )?(describe|explain|summari[sz]e) (the|your|what|why|how|any|this)\b`,
  String.raw`^(provide|include|add|write|enter|insert) (a|an|the|any|your)( \w+)? (summary|description|explanation|context|details|screenshots?)\b`,
  String.raw`^(replace|delete|remove) this (text|line|section|comment|template)\b`,
  String.raw`^thank(s| you) for (your|contributing|the)\b`,
  String.raw`^(what|why|how|which|does|is|are|did|have) .*\?$`
].join("|"), "i");
var PLACEHOLDER = /^(n\/?a|none|todo|tbd|wip|-+|\.+|…|no response)$/i;
function withoutComments(text2) {
  let result = "";
  let position = 0;
  for (; ; ) {
    const open = text2.indexOf("<!--", position);
    if (open < 0) return result + text2.slice(position);
    result += text2.slice(position, open);
    const close = text2.indexOf("-->", open + 4);
    if (close < 0) return result;
    position = close + 3;
  }
}
function isTemplateLine(line) {
  if (/^#{1,6}(\s|$)/.test(line) || /^[-*+]\s*\[[ xX]?\]/.test(line)) return true;
  const text2 = line.replace(/^[-*+>\s]+/, "").replace(/^[_*`]+|[_*`]+$/g, "").trim();
  if (text2 === "") return true;
  const isBareLabel = /^[^.!?]{1,40}:$/.test(text2) || /^\*\*[^*]{1,60}\*\*:?$/.test(line);
  const isEmptyReference = /^(fix(es)?|close[sd]?|resolves?|issue|related to):?\s*#?\s*(\(?issue\)?)?$/i.test(text2);
  return isBareLabel || isEmptyReference || PROMPT.test(text2) || PLACEHOLDER.test(text2);
}
function isMostlyNonLatin(text2) {
  const letters = text2.match(new RegExp("\\p{L}", "gu")) ?? [];
  const nonLatin = letters.filter((letter) => !new RegExp("\\p{Script=Latin}", "u").test(letter));
  return letters.length > 0 && nonLatin.length / letters.length > NON_LATIN_SHARE;
}
function assessDescription(body) {
  const text2 = body.slice(0, MAX_BODY_CHARS);
  if (text2.trim() === "") return "empty";
  const prose = withoutComments(text2).split(/\r?\n/).map((line) => line.trim()).filter((line) => !isTemplateLine(line)).join("\n");
  if (prose === "") return "template";
  const explained = prose.length >= LONG_PROSE_CHARS || REASON.test(prose) || isMostlyNonLatin(prose);
  return explained ? "explained" : "no-reason";
}

// src/core/pr/invisible.ts
var INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;
var MISLEADING = /(?!\u200C|\u200D|[\uFE00-\uFE0F]|[\u{E0100}-\u{E01EF}])[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
function showInvisible(text2) {
  return text2.replace(INVISIBLE, (char) => `\\u{${(char.codePointAt(0) ?? 0).toString(16).toUpperCase()}}`);
}
function withoutInvisible(text2) {
  return text2.replace(INVISIBLE, "");
}
function isMisleading(text2) {
  return MISLEADING.test(text2);
}

// src/core/pr/paths.ts
function directories(path) {
  return path.split("/").slice(0, -1);
}
var SOURCE_EXTENSIONS2 = /* @__PURE__ */ new Set([
  "ts",
  "tsx",
  "mts",
  "cts",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "vue",
  "svelte",
  "astro",
  "py",
  "go",
  "rs",
  "rb",
  "java",
  "kt",
  "scala",
  "groovy",
  "cs",
  "fs",
  "php",
  "swift",
  "m",
  "mm",
  "c",
  "h",
  "cc",
  "cpp",
  "cxx",
  "hpp",
  "ex",
  "exs",
  "erl",
  "dart",
  "lua",
  "hs",
  "clj",
  "zig",
  "jl",
  "r",
  "pl"
]);
var INLINE_TEST_EXTENSIONS = /* @__PURE__ */ new Set(["rs", "zig"]);
function hasInlineTests(path) {
  return INLINE_TEST_EXTENSIONS.has(extensionOf(path));
}
var TEST_DIRECTORY = /^(tests?|__tests__|__mocks__|__fixtures__|specs?|e2e|testing|testdata|cypress|playwright|androidTest|.*[.-]tests?)$/i;
var TEST_TARGET = /^[A-Z]\w*Tests$/;
var TEST_NAME2 = [
  // foo.test.ts, foo_test.go, foo-spec.js, foo_spec.rb, foo.cy.ts, foo_unittest.cc, foo.test-d.ts
  /(^|[._-])(tests?|specs?|e2e|unittest|cy|test-d)\.[^.]+$/i,
  // test_foo.py, test-helpers.ts
  /^test[_-]/i,
  // FooTest.java, FooTests.cs, FooSpec.scala, FooIT.java
  /[a-z0-9](Tests?|TestCase|Spec|IT)\.(java|kt|scala|groovy|cs|fs|php|swift|m|mm|cpp|cc|hs)$/,
  /^Test[A-Z]\w*\.(java|kt|cs)$/,
  /^conftest\.py$/
];
function isTestPath(path) {
  return directories(path).some((dir) => TEST_DIRECTORY.test(dir) || TEST_TARGET.test(dir)) || TEST_NAME2.some((pattern) => pattern.test(baseName(path)));
}
var VENDORED_DIRECTORIES = /* @__PURE__ */ new Set(["vendor", "node_modules", "third_party", "third-party", "Pods"]);
var GENERATED_NAME = /(\.min\.(js|css)|\.(js|mjs|cjs|css)\.map|\.bundle\.js|\.pb\.(go|cc|h)|_pb2(_grpc)?\.pyi?|\.(g|freezed)\.dart|\.designer\.cs|[._-]generated\.\w+)$/i;
function isVendored(path) {
  return directories(path).some((dir) => VENDORED_DIRECTORIES.has(dir));
}
function isSnapshot(path) {
  return path.endsWith(".snap") || directories(path).includes("__snapshots__");
}
function isBuildOutput(path) {
  if (isVendored(path)) return false;
  return directories(path).some((dir) => dir === "dist" || dir === "__generated__") || GENERATED_NAME.test(baseName(path));
}
var DOCS_EXTENSIONS = /* @__PURE__ */ new Set(["md", "mdx", "markdown", "rst", "adoc"]);
var DOCS_NAME = /^(readme|license|licence|copying|notice|changelog|changes|authors|contributors|contributing)(\.txt)?$/i;
function isDocs(path) {
  const [top] = directories(path);
  return top === "docs" || top === "doc" || DOCS_EXTENSIONS.has(extensionOf(path)) || DOCS_NAME.test(baseName(path));
}
var SUPPORT_DIRECTORY = /^(examples?|samples?|demos?|benchmarks?|\..+)$/i;
var SUPPORT_TOP_DIRECTORY = /^(scripts|tools)$/i;
var SUPPORT_NAME = /(\.config\.[cm]?[jt]s|\.d\.[cm]?ts|\.stories\.[jt]sx?|rc\.[cm]?js)$|^(setup|noxfile)\.py$|^(gulpfile|gruntfile)\.[cm]?js$|^build\.rs$|^mix\.exs$/i;
var GENERATOR_INPUT_EXTENSIONS = /* @__PURE__ */ new Set([
  "proto",
  "thrift",
  "fbs",
  "avsc",
  "graphql",
  "gql",
  "json",
  "yaml",
  "yml",
  "toml",
  "xml",
  "xsd",
  "sql",
  "css",
  "scss",
  "sass",
  "less",
  "styl",
  "html",
  "hbs",
  "ejs",
  "pug",
  "wasm",
  "svg"
]);
function canProduceOutput(path, kind) {
  if (directories(path).some((dir) => dir.startsWith("."))) return false;
  return kind === "source" || kind === "support" || kind === "other" && GENERATOR_INPUT_EXTENSIONS.has(extensionOf(path));
}
function kindOf(path) {
  if (isLockfile(path) || isVendored(path) || isBuildOutput(path) || isSnapshot(path)) return "derived";
  if (isTestPath(path)) return "test";
  if (isDocs(path)) return "docs";
  if (!SOURCE_EXTENSIONS2.has(extensionOf(path))) return "other";
  const parents = directories(path);
  const supporting = SUPPORT_NAME.test(baseName(path)) || SUPPORT_TOP_DIRECTORY.test(parents[0] ?? "") || parents.some((dir) => SUPPORT_DIRECTORY.test(dir));
  return supporting ? "support" : "source";
}

// src/core/pr/scope.ts
var CONTAINER_DIRECTORIES = /* @__PURE__ */ new Set([
  "packages",
  "apps",
  "libs",
  "modules",
  "crates",
  "services",
  "plugins",
  "extensions",
  "projects",
  "workspaces",
  "src",
  "lib",
  "pkg",
  "internal",
  "cmd",
  "app"
]);
function areaName(path) {
  const directories2 = path.split("/").slice(0, -1);
  const [first, second] = directories2;
  if (first === void 0) return "";
  return second !== void 0 && CONTAINER_DIRECTORIES.has(first) ? `${first}/${second}` : first;
}
function belongsToArea(name) {
  return name !== "" && !CONTAINER_DIRECTORIES.has(name);
}
function groupByArea(changes) {
  const areas = /* @__PURE__ */ new Map();
  for (const { path, graphPaths, lines } of changes) {
    const name = areaName(path);
    if (!belongsToArea(name)) continue;
    const area = areas.get(name) ?? { name, paths: [], graphPaths: [], lines: 0 };
    area.paths.push(path);
    area.graphPaths.push(...graphPaths);
    area.lines += lines;
    areas.set(name, area);
  }
  return [...areas.values()];
}
function areasInGraph(areas, graph) {
  return areas.filter((area) => area.graphPaths.some((path) => graph.importsOf(path).length > 0 || graph.importedBy(path).length > 0));
}
function unrelatedGroups(areas, graph) {
  let groups = areas.map((area) => [area]);
  for (const area of areas) {
    const reached = new Set(graph.dependents(area.graphPaths).map(({ path }) => areaName(path)));
    const connected = groups.filter((group) => group.some(({ name }) => name === area.name || reached.has(name)));
    groups = [...groups.filter((group) => !connected.includes(group)), connected.flat()];
  }
  return groups;
}

// src/core/pr/sensitive.ts
var AUTH_WORDS = /* @__PURE__ */ new Set([
  "auth",
  "authn",
  "authz",
  "authentication",
  "authorization",
  "oauth",
  "oauth2",
  "oidc",
  "saml",
  "sso",
  "login",
  "signin",
  "password",
  "passwords",
  "permission",
  "permissions",
  "rbac",
  "acl",
  "jwt",
  "csrf",
  "credential",
  "credentials",
  "secret",
  "secrets"
]);
var CRYPTO_WORDS = /* @__PURE__ */ new Set([
  "crypto",
  "cryptography",
  "cipher",
  "encrypt",
  "encryption",
  "decrypt",
  "decryption",
  "hmac",
  "tls",
  "ssl",
  "keystore"
]);
var EXECUTABLE_BINARY = /\.(exe|dll|so|dylib|jar|node|wasm|bin|msi|deb|rpm|apk)$/i;
var INSTALL_SCRIPT = /^((pre|post)?install(er)?\.(sh|bash|ps1|bat|cmd|[cm]?[jt]s|py)|setup\.(py|sh)|build\.rs)$/i;
var SECRET_FILE = /^(\.env(\..+)?|\.npmrc|\.pypirc|\.netrc|.*\.(pem|key|p12|pfx|keystore|jks))$/i;
function words(path) {
  return path.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/);
}
function isCode2(path) {
  const kind = kindOf(path);
  return (kind === "source" || kind === "support" || kind === "other") && !/\.(css|scss|less|svg|png|jpe?g|gif|webp)$/i.test(path);
}
var CATEGORIES = [
  {
    label: "CI workflows or actions",
    matches: (path) => /^\.github\/(workflows|actions)\//.test(path) || /^action\.ya?ml$/.test(baseName(path)) || /^(\.gitlab-ci\.yml|\.circleci\/.+|Jenkinsfile|azure-pipelines\.yml)$/.test(path)
  },
  { label: "code ownership rules", matches: (path) => /^((\.github|docs)\/)?CODEOWNERS$/.test(path) },
  {
    label: "install or build hooks",
    matches: (path) => INSTALL_SCRIPT.test(baseName(path)) || /^\.husky\//.test(path)
  },
  {
    label: "container setup",
    matches: (path) => /^((.+\.)?(Dockerfile|Containerfile)(\..+)?|(docker-)?compose(\..+)?\.ya?ml)$/i.test(baseName(path))
  },
  { label: "credential files", matches: (path) => SECRET_FILE.test(baseName(path)) },
  { label: "executable binaries", matches: (path) => EXECUTABLE_BINARY.test(path) },
  { label: "authentication or permissions", matches: (path) => isCode2(path) && words(path).some((word) => AUTH_WORDS.has(word)) },
  { label: "cryptography", matches: (path) => isCode2(path) && words(path).some((word) => CRYPTO_WORDS.has(word)) },
  { label: "dependency manifests", matches: isManifest }
];
function findSensitive(paths) {
  const byLabel = /* @__PURE__ */ new Map();
  for (const path of paths) {
    const visible = withoutInvisible(path);
    const category = CATEGORIES.find((candidate) => candidate.matches(visible));
    if (!category) continue;
    byLabel.set(category.label, [...byLabel.get(category.label) ?? [], path]);
  }
  return CATEGORIES.flatMap(({ label }) => {
    const matched = byLabel.get(label);
    return matched ? [{ label, paths: matched }] : [];
  });
}

// src/core/pr/analyze.ts
var SMALL_CHANGE_LINES = 10;
var UNTESTED_WARN_LINES = 100;
var LARGE_CHANGE_LINES = 400;
var VERY_LARGE_CHANGE_LINES = 1e3;
var MIN_AREA_LINES = 10;
var UNRELATED_AREAS_NOTE = 3;
var UNRELATED_AREAS_WARN = 5;
var UNLINKED_AREAS_NOTE = 5;
var MECHANICAL_MIN_FILES = 10;
var MECHANICAL_MAX_LINES_PER_FILE = 20;
var MAX_EVIDENCE = 10;
var byPath = (a, b) => compareText(a.path, b.path);
var pathsOf = (files) => files.map(({ path }) => path);
var knownPaths = ({ path, status, previousPath }) => status === "renamed" && previousPath !== void 0 ? [path, previousPath] : [path];
var visibleKind = (path) => kindOf(withoutInvisible(path));
var totalLines = (files) => files.reduce((sum, file) => sum + file.lines, 0);
var largestFirst = (files) => [...files].sort((a, b) => b.lines - a.lines || byPath(a, b));
function signal(id, level, title, detail, evidence = []) {
  return { id, level, title, detail, evidence: evidence.slice(0, MAX_EVIDENCE) };
}
function describeChange(pr, graph) {
  const files = pr.files.map((file) => ({ ...file, kind: visibleKind(file.path), lines: file.additions + file.deletions })).sort(byPath);
  const reviewable = files.filter((file) => file.kind !== "derived" && file.status !== "removed");
  const reviewableLines = totalLines(reviewable);
  const isDependencyFile = (path) => isManifest(path) || isLockfile(path);
  return {
    pr,
    graph,
    files,
    reviewable,
    reviewableLines,
    isSmall: reviewableLines <= SMALL_CHANGE_LINES && !pr.filesTruncated,
    isRevert: /^Revert "/.test(pr.title) || /^Reverts [\w.-]+\/[\w.-]+#\d+/m.test(pr.body),
    isDependencyUpdate: !pr.filesTruncated && files.some(({ path, status }) => isLockfile(path) && status !== "removed") && files.every(({ path, additions, deletions }) => !isManifest(path) || additions === deletions) && files.every(({ path, kind }) => kind === "docs" || isDependencyFile(path))
  };
}
function descriptionSignal({ pr, files, isSmall, isRevert, isDependencyUpdate, reviewable }) {
  const state = assessDescription(pr.body);
  const evidence = pathsOf(largestFirst(files));
  if (state === "explained") {
    return signal(
      "description",
      "ok",
      "Description has some context",
      "It has a link, an issue reference, a word that usually introduces a reason, or longer text. Whether it is accurate is not checked.",
      evidence
    );
  }
  const exemption = pr.draft ? "This is a draft, so the description can still be filled in." : isRevert ? "This is a revert, so the original change carries the context." : isDependencyUpdate ? "Only dependency files and docs changed, so the diff speaks for itself." : isSmall ? "The change is small enough to read without one." : null;
  if (exemption) return signal("description", "ok", pr.draft ? "Description can wait" : "Description not required", exemption, evidence);
  if (state === "no-reason") {
    return signal(
      "description",
      "note",
      "Description may not say why",
      "It says what changed, but no reason or linked issue was found. One sentence on the reason helps reviewers.",
      evidence
    );
  }
  const level = !pr.filesTruncated && reviewable.every(({ kind }) => kind === "docs") ? "note" : "warn";
  return state === "empty" ? signal("description", level, "Description is empty", "A sentence on what changed and why would help reviewers.", evidence) : signal(
    "description",
    level,
    "Description is only a template",
    "It has headings, prompts or a checklist, but no text about this change.",
    evidence
  );
}
function withoutTestCoverage(source, tests, graph) {
  const covered = new Set(walk(tests, (path) => graph.importsOf(path)).map(({ path }) => path));
  return source.filter((file) => !knownPaths(file).some((path) => covered.has(path)));
}
function testsSignal({ pr, graph, files, reviewable }) {
  const source = largestFirst(reviewable.filter(({ kind }) => kind === "source"));
  if (source.length === 0) {
    return pr.filesTruncated ? signal("tests", "ok", "Tests not checked", "The listed files contain no application source. Files that were not listed may.", pathsOf(files)) : signal("tests", "ok", "No tests expected", "No application source was added or edited.", pathsOf(files));
  }
  const tests = files.filter(({ kind }) => kind === "test");
  const updatedTests = tests.filter(({ status, lines: lines2 }) => status !== "removed" && lines2 > 0);
  if (updatedTests.length > 0) {
    return signal(
      "tests",
      "ok",
      "Tests changed with the source",
      `${plural(updatedTests.length, "test file")} changed alongside ${plural(source.length, "source file")}.`,
      pathsOf(updatedTests)
    );
  }
  const judged = source.filter(({ path }) => !hasInlineTests(path));
  const lines = totalLines(judged);
  const exemption = judged.length === 0 ? "Tests in this language usually live inside source files, so file paths cannot show whether they changed." : pr.draft ? "No test file changed yet. This is a draft, so tests may still follow." : lines <= SMALL_CHANGE_LINES ? `Only ${plural(lines, "source line")} changed, so new tests may not be needed.` : null;
  if (exemption) return signal("tests", "ok", "Tests not checked", exemption, pathsOf(source));
  const evidence = pathsOf(judged);
  const summary = `${plural(lines, "line")} changed in ${plural(judged.length, "source file")}, with no test file added or updated${pr.filesTruncated ? " among the listed files" : ""}.`;
  const removedTests = tests.filter(({ status }) => status === "removed");
  if (removedTests.length > 0) {
    return signal(
      "tests",
      "warn",
      "Tests were removed, none updated",
      `${summary} ${plural(removedTests.length, "test file was", "test files were")} deleted.`,
      [...pathsOf(removedTests), ...evidence]
    );
  }
  const existing = graph?.dependents(judged.flatMap(knownPaths)).filter(({ path }) => kindOf(path) === "test") ?? [];
  const uncovered = graph ? withoutTestCoverage(judged, pathsOf(existing), graph) : judged;
  const level = totalLines(uncovered) >= UNTESTED_WARN_LINES ? "warn" : "note";
  if (existing.length > 0) {
    return signal(
      "tests",
      level,
      "No tests changed",
      `${summary} ${plural(existing.length, "existing test file depends", "existing test files depend")} on this change; check that the new behaviour is covered.`,
      [...evidence.slice(0, MAX_EVIDENCE / 2), ...pathsOf(existing)]
    );
  }
  return signal("tests", level, "No tests changed", summary, evidence);
}
function isMechanical(files) {
  return files.length >= MECHANICAL_MIN_FILES && files.every(({ lines }) => lines <= MECHANICAL_MAX_LINES_PER_FILE);
}
function scopeSignal({ pr, graph, files, reviewable }) {
  const source = reviewable.filter(({ kind }) => kind === "source");
  const areas = groupByArea(source.map((file) => ({ ...file, graphPaths: knownPaths(file) }))).filter(({ lines }) => lines >= MIN_AREA_LINES);
  const evidence = areas.flatMap(({ paths }) => paths.slice(0, 1));
  const fallbackEvidence = evidence.length > 0 ? evidence : pathsOf(largestFirst(files));
  const ok = (detail) => signal("scope", "ok", pr.filesTruncated ? "Scope of the listed files" : "Scope looks focused", detail, fallbackEvidence);
  const among = pr.filesTruncated ? " among the listed files" : "";
  if (areas.length < UNRELATED_AREAS_NOTE) {
    return ok(source.length === 0 ? `No application source was added or edited${among}.` : `Fewer than ${UNRELATED_AREAS_NOTE} areas have ${MIN_AREA_LINES} or more changed source lines${among}.`);
  }
  if (pr.draft) return ok(`${plural(areas.length, "area")} changed. Scope is not judged for drafts.`);
  if (isMechanical(source)) return ok(`${plural(source.length, "source file")} changed by a few lines each, which looks like one repeated edit.`);
  const known = graph ? areasInGraph(areas, graph) : [];
  if (graph && known.length > 0) {
    const groups = unrelatedGroups(known, graph);
    if (groups.length < UNRELATED_AREAS_NOTE) return ok(`${plural(areas.length, "area")} changed, and most are linked by imports.`);
    return signal(
      "scope",
      groups.length >= UNRELATED_AREAS_WARN ? "warn" : "note",
      "Several unrelated areas changed",
      `${plural(groups.length, "part")} of this change have no import path between them. Smaller pull requests may be easier to review.`,
      groups.flatMap((group) => group[0]?.paths.slice(0, 1) ?? [])
    );
  }
  if (areas.length < UNLINKED_AREAS_NOTE) return ok(`${plural(areas.length, "area")} changed. Links between them are unknown.`);
  return signal(
    "scope",
    "note",
    "Many areas changed",
    `${plural(areas.length, "area")} changed. No dependency data was available to tell whether they are related.`,
    evidence
  );
}
function sizeSignal({ pr, files, reviewable, reviewableLines }) {
  const derived = files.filter(({ kind }) => kind === "derived").length;
  const removed = files.filter(({ kind, status }) => kind !== "derived" && status === "removed").length;
  const testLines = totalLines(reviewable.filter(({ kind }) => kind === "test"));
  const detail = [
    `${pr.filesTruncated ? "At least " : ""}${plural(reviewableLines, "line")} to review in ${plural(reviewable.length, "file")}${testLines > 0 ? `, ${testLines.toLocaleString("en-US")} of them in tests` : ""}.`,
    derived > 0 ? `Not counted: ${plural(derived, "lock, generated or vendored file")}.` : "",
    removed > 0 ? `Not counted: ${plural(removed, "deleted file")}.` : ""
  ].filter((part) => part !== "").join(" ");
  const evidence = pathsOf(largestFirst(reviewable.length > 0 ? reviewable : files));
  if (pr.filesTruncated) {
    return signal(
      "size",
      "warn",
      "Not every changed file was checked",
      `Only the first ${plural(files.length, "file")} could be listed, and every check here covers those alone. ${detail}`,
      evidence
    );
  }
  if (reviewableLines <= LARGE_CHANGE_LINES || pr.draft) return signal("size", "ok", "Size", detail, evidence);
  return reviewableLines > VERY_LARGE_CHANGE_LINES ? signal("size", "warn", "Very large change", `${detail} Splitting it would make review easier.`, evidence) : signal("size", "note", "Large change", detail, evidence);
}
function sensitiveSignal({ pr, files, isDependencyUpdate }) {
  const matches = findSensitive(files.flatMap(knownPaths));
  const evidence = matches.flatMap(({ paths }) => paths);
  const touched = `Touches ${matches.map(({ label }) => label).join(", ")}.`;
  const misleading = pathsOf(files.filter(({ status }) => status !== "removed")).filter(isMisleading);
  if (misleading.length > 0) {
    return signal(
      "sensitive",
      "warn",
      "File names contain hidden characters",
      `${plural(misleading.length, "path has", "paths have")} control, bidirectional or zero-width characters, which can make a name look like another.` + (matches.length > 0 ? ` ${touched}` : ""),
      [.../* @__PURE__ */ new Set([...misleading, ...evidence])]
    );
  }
  if (matches.length === 0) {
    return signal(
      "sensitive",
      "ok",
      pr.filesTruncated ? "No sensitive paths among the listed files" : "No sensitive paths",
      `No workflow, auth, crypto, install, container or dependency manifest was recognised by path${pr.filesTruncated ? ", but only the listed files were checked" : ""}.`,
      pathsOf(files)
    );
  }
  if (isDependencyUpdate && matches.every(({ paths }) => paths.every(isManifest))) {
    return signal("sensitive", "ok", "Dependency update", "Versions changed in dependency files, and nothing else but docs.", evidence);
  }
  return signal(
    "sensitive",
    "note",
    "Worth a closer look",
    `${touched} Small edits here can have wide effects.`,
    evidence
  );
}
function generatedSignal({ pr, files }) {
  const live = files.filter(({ status }) => status !== "removed");
  const locks = lockfilesWithoutManifest(pathsOf(files)).filter((path) => live.some((file) => file.path === path));
  const outputs = pathsOf(live.filter(({ path }) => isBuildOutput(path)));
  if (locks.length === 0 && outputs.length === 0) {
    const lockfiles = pathsOf(live.filter(({ path }) => isLockfile(path)));
    if (pr.filesTruncated) {
      return signal(
        "generated",
        "ok",
        "Generated files not fully checked",
        "No mismatch was found among the listed files. Files that were not listed may have one.",
        pathsOf(files)
      );
    }
    return lockfiles.length > 0 ? signal("generated", "ok", "Lockfile looks consistent", "No lockfile changed without a manifest of its kind.", lockfiles) : signal("generated", "ok", "No generated files to check", "No lockfile or build output was added or edited.", pathsOf(files));
  }
  if (pr.filesTruncated) {
    return signal(
      "generated",
      "ok",
      "Generated files not checked",
      "GitHub did not list every changed file, so the matching sources may be missing here.",
      [...outputs, ...locks]
    );
  }
  const titleNamesDependencies = /\b(bump|deps?|dependenc(y|ies)|lock ?files?|audit)\b/i.test(pr.title);
  const hasPossibleSource = files.some(({ path, kind }) => isManifest(path) || titleNamesDependencies && isLockfile(path) || canProduceOutput(path, kind));
  if (outputs.length > 0 && !hasPossibleSource) {
    return signal(
      "generated",
      "warn",
      "Build output changed without its source",
      `${plural(outputs.length, "generated file")} changed, but no source or configuration that could produce them did. The next build may overwrite this.`,
      outputs
    );
  }
  if (locks.length > 0 && !titleNamesDependencies) {
    return signal(
      "generated",
      "note",
      "Lockfile changed without its manifest",
      "This is normal for an indirect dependency update, and can also be left over from a local install.",
      locks
    );
  }
  return signal(
    "generated",
    "ok",
    "Generated files look consistent",
    locks.length > 0 ? "A lockfile changed without its manifest, which fits the dependency update named in the title." : "Build output changed together with other files.",
    [...outputs, ...locks]
  );
}
function impactedFiles(files, graph) {
  return graph.dependents(files.flatMap(knownPaths)).sort((a, b) => a.distance - b.distance || byPath(a, b));
}
function analyzePullRequest(pr, graph) {
  const change = describeChange(pr, graph);
  return {
    signals: [
      descriptionSignal(change),
      testsSignal(change),
      scopeSignal(change),
      sizeSignal(change),
      sensitiveSignal(change),
      generatedSignal(change)
    ],
    changed: pr.files,
    impacted: graph ? impactedFiles(pr.files, graph) : [],
    impactKnown: graph !== null
  };
}

// src/core/pr/escape.ts
var MAX_CODE_CHARS = 160;
var MAX_TEXT_CHARS = 400;
function shorten(text2, limit) {
  const chars = [...text2];
  if (chars.length <= limit) return text2;
  const half = Math.floor((limit - 1) / 2);
  return `${chars.slice(0, half).join("")}\u2026${chars.slice(-half).join("")}`;
}
function inlineCode(untrusted) {
  const text2 = shorten(showInvisible(untrusted), MAX_CODE_CHARS);
  const longestRun = Math.max(0, ...(text2.match(/`+/g) ?? []).map((run2) => run2.length));
  const fence = "`".repeat(longestRun + 1);
  const pad = /^[ `]|[ `]$/.test(text2) || text2 === "" ? " " : "";
  return `${fence}${pad}${text2}${pad}${fence}`;
}
function plainText(text2) {
  return shorten(showInvisible(text2), MAX_TEXT_CHARS).replace(/@|#(?=\d)|:(?=\/\/)|\bwww(?=\.)/gi, (match) => `${match}\u200B`).replace(/[&<>"'`*_~[\]()!|\\{}$]/g, (char) => `&#${char.charCodeAt(0)};`);
}

// src/core/pr/markdown.ts
var REPORT_MARKER = "<!-- repocity-report -->";
var MAX_REPORT_CHARS = 6e4;
var MAX_IMPACTED_LISTED = 100;
var MAX_EVIDENCE_LISTED = 5;
var MAX_NOTES = 6;
var LEVEL_ORDER = { warn: 0, note: 1, ok: 2 };
var LEVEL_LABEL = { warn: "Check", note: "Note", ok: "OK" };
function resultLine({ filesTruncated }, report2) {
  const checks = report2.signals.filter(({ level }) => level === "warn").length;
  const notes = report2.signals.filter(({ level }) => level === "note").length;
  const parts = [checks > 0 ? plural(checks, "thing to check", "things to check") : "", notes > 0 ? plural(notes, "note") : ""].filter((part) => part !== "");
  const quiet = filesTruncated ? "nothing found in the files that were checked" : "nothing needs attention";
  return `**RepoCity:** ${parts.length > 0 ? parts.join(", ") : quiet}`;
}
function impactSummary({ filesTruncated }, { changed, impacted, impactKnown }) {
  if (!impactKnown) return "Impact on other files is unknown: no dependency map was available.";
  const unchecked = changed.filter(({ path }) => isCode(path) && !hasReadableImports(path)).length;
  const them = filesTruncated ? "the listed ones" : "them";
  const found = impacted.length > 0 ? `${plural(impacted.length, "other file depends", "other files depend")} on ${them}, directly or indirectly.` : unchecked === changed.length && unchecked > 0 ? "" : `No other JavaScript, TypeScript or Python file was found that imports ${them}.`;
  const gap = unchecked > 0 ? `Impact is unknown for ${plural(unchecked, "changed file")} in languages whose imports RepoCity cannot read.` : "";
  return [found, gap].filter((part) => part !== "").join(" ");
}
function changeLine(pr, report2) {
  const files = `${pr.filesTruncated ? "at least " : ""}${plural(report2.changed.length, "file")}`;
  return `${inlineCode(pr.title)} changes ${files}. ${impactSummary(pr, report2)}`;
}
function attentionItem({ id, level, title, detail, evidence }) {
  const listed = id === "description" ? "" : evidence.slice(0, MAX_EVIDENCE_LISTED).map(inlineCode).join(", ");
  const paths = listed === "" ? "" : `
  ${listed}`;
  return `- **${LEVEL_LABEL[level]}: ${plainText(title)}.** ${plainText(detail)}${paths}`;
}
function details(summary, lines) {
  return `<details><summary>${summary}</summary>

${lines.join("\n")}

</details>`;
}
function impactedSection(impacted, budget) {
  const lines = [];
  let used = 0;
  for (const { path, distance } of impacted.slice(0, MAX_IMPACTED_LISTED)) {
    const line = `- ${inlineCode(path)} ${distance === 1 ? "direct" : `${distance} steps away`}`;
    if (used + line.length + 1 > budget) break;
    used += line.length + 1;
    lines.push(line);
  }
  const hidden = impacted.length - lines.length;
  if (hidden > 0) lines.push(`- and ${hidden.toLocaleString("en-US")} more`);
  return details(`Impacted files (${impacted.length.toLocaleString("en-US")})`, lines);
}
function cityLine(url) {
  return `[See this change in the city](<${url.replace(/[<>\\\s]/g, encodeURIComponent)}>)`;
}
function renderReportMarkdown(pr, report2, coverageNotes = [], cityUrl = null) {
  const ordered = [...report2.signals].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
  const attention = ordered.filter(({ level }) => level !== "ok");
  const passed = ordered.filter(({ level }) => level === "ok");
  const notes = [...coverageNotes];
  if (report2.impactKnown) notes.push("Imports are read from JavaScript, TypeScript and Python files only, so importers in Vue, Svelte or other files are not listed.");
  if (report2.impactKnown && report2.changed.some(({ status, previousPath }) => status === "renamed" && previousPath === void 0)) {
    notes.push("GitHub did not give the old path of every renamed file, so files that import those are not listed as impacted.");
  }
  const before = [REPORT_MARKER, resultLine(pr, report2), changeLine(pr, report2)];
  if (cityUrl !== null) before.push(cityLine(cityUrl));
  if (attention.length > 0) before.push(attention.map(attentionItem).join("\n"));
  const after = [];
  if (passed.length > 0) {
    after.push(details(`Other checks (${passed.length})`, passed.map(({ title, detail }) => `- ${plainText(title)}: ${plainText(detail)}`)));
  }
  const footer = ["Based on file paths, line counts, the title and the description. Signals are about the change and can be wrong.", ...notes.slice(0, MAX_NOTES).map(plainText)];
  after.push(`<sub>${footer.join(" ")}</sub>`);
  const fixedLength = [...before, ...after].join("\n\n").length;
  const impacted = report2.impacted.length > 0 ? [impactedSection(report2.impacted, MAX_REPORT_CHARS - fixedLength - 200)] : [];
  return [...before, ...impacted, ...after].join("\n\n") + "\n";
}

// action/cityUrl.ts
var MAX_SITE_LENGTH = 200;
var SITE = /^https:\/\/[a-z0-9.-]+(:\d{1,5})?(\/[\w.~%/-]*)?$/i;
function cityPullUrl(site, { owner, name }, number) {
  if (site.length > MAX_SITE_LENGTH || !SITE.test(site) || !URL.canParse(site)) return null;
  return `${new URL(site).href}#/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/pull/${number}`;
}

// action/comment.ts
var API = "https://api.github.com";
var REQUEST_TIMEOUT_MS = 3e4;
var COMMENTS_PER_PAGE = 100;
var MAX_COMMENT_PAGES = 30;
var WORKFLOW_BOT = "github-actions[bot]";
var GitHubRequestError = class extends Error {
  /** The token lacks permission. GitHub also uses 403 for rate limits, which this excludes. */
  isForbidden;
  constructor({ status, headers }, action) {
    super(`GitHub answered ${status} when RepoCity tried to ${action}.`);
    this.name = "GitHubRequestError";
    this.isForbidden = status === 403 && !headers.has("retry-after") && headers.get("x-ratelimit-remaining") !== "0";
  }
};
async function request(target, action, path, method = "GET", body) {
  const response = await target.fetch(`${API}${path}`, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${target.token}`,
      "user-agent": "repocity-action",
      "x-github-api-version": "2022-11-28",
      ...body === void 0 ? {} : { "content-type": "application/json" }
    },
    ...body === void 0 ? {} : { body: JSON.stringify({ body }) },
    // A redirect could carry the token to another host.
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!response.ok) throw new GitHubRequestError(response, action);
  return response.json();
}
function parseComment(value) {
  if (typeof value !== "object" || value === null) return null;
  const { id, body, user } = value;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || typeof body !== "string" || typeof user?.login !== "string") return null;
  return { id, body, author: user.login };
}
async function ownLogin(target) {
  try {
    const user = await request(target, "identify itself", "/user");
    const login = typeof user === "object" && user !== null ? user.login : void 0;
    return typeof login === "string" ? login : WORKFLOW_BOT;
  } catch (error) {
    if (error instanceof GitHubRequestError && error.isForbidden) return WORKFLOW_BOT;
    throw error;
  }
}
async function findOwnComment(target, commentsPath) {
  const author = await ownLogin(target);
  for (let page = 1; page <= MAX_COMMENT_PAGES; page += 1) {
    const listed = await request(target, "list comments", `${commentsPath}?per_page=${COMMENTS_PER_PAGE}&page=${page}`);
    if (!Array.isArray(listed)) throw new Error("GitHub returned an unexpected comment list.");
    const own = listed.map(parseComment).find((comment) => comment?.author === author && comment.body.startsWith(REPORT_MARKER));
    if (own) return own;
    if (listed.length < COMMENTS_PER_PAGE) return null;
  }
  throw new Error("This pull request has too many comments to find the previous report.");
}
async function upsertComment(target, body) {
  const issues = `/repos/${encodeURIComponent(target.repository.owner)}/${encodeURIComponent(target.repository.name)}/issues`;
  const commentsPath = `${issues}/${target.number}/comments`;
  const existing = await findOwnComment(target, commentsPath);
  if (!existing) {
    await request(target, "create its comment", commentsPath, "POST", body);
    return "created";
  }
  if (existing.body.trimEnd() === body.trimEnd()) return "unchanged";
  await request(target, "update its comment", `${issues}/comments/${existing.id}`, "PATCH", body);
  return "updated";
}

// action/config.ts
var API_URL = "https://api.github.com";
var SUPPORTED_EVENTS = ["pull_request", "pull_request_target"];
function input(env, name) {
  return (env[`INPUT_${name.toUpperCase()}`] ?? "").trim();
}
function oneOf(env, name, allowed, fallback) {
  const value = input(env, name);
  if (value === "") return fallback;
  const match = allowed.find((candidate) => candidate === value.toLowerCase());
  if (match === void 0) throw new Error(`Input "${name}" must be one of: ${allowed.join(", ")}.`);
  return match;
}
function readToken(env) {
  return input(env, "github-token");
}
function readConfig(env) {
  const token = readToken(env);
  if (!/^[\w.-]+$/.test(token)) throw new Error('Input "github-token" is empty or malformed.');
  if (!SUPPORTED_EVENTS.includes(env.GITHUB_EVENT_NAME ?? "")) {
    throw new Error(`RepoCity runs on ${SUPPORTED_EVENTS.join(" and ")} events only.`);
  }
  if ((env.GITHUB_API_URL ?? API_URL) !== API_URL) throw new Error("RepoCity supports GitHub.com only, not GitHub Enterprise Server.");
  const repository = /^([A-Za-z0-9-]+)\/([\w.-]+)$/.exec(env.GITHUB_REPOSITORY ?? "");
  if (!repository?.[1] || !repository[2]) throw new Error("GITHUB_REPOSITORY is missing or malformed.");
  if (!env.GITHUB_EVENT_PATH) throw new Error("GITHUB_EVENT_PATH is missing.");
  return {
    token,
    comment: oneOf(env, "comment", ["true", "false"], "true") === "true",
    failOnWarn: oneOf(env, "fail-on", ["none", "warn"], "none") === "warn",
    citySite: input(env, "city-url"),
    repository: { owner: repository[1], name: repository[2] },
    eventPath: env.GITHUB_EVENT_PATH
  };
}
function property(value, key) {
  return typeof value === "object" && value !== null ? value[key] : void 0;
}
function parseEvent(payload) {
  const pull = property(payload, "pull_request");
  const number = property(pull, "number");
  const baseBranch = property(property(pull, "base"), "ref");
  if (typeof number !== "number" || !Number.isSafeInteger(number) || number < 1 || typeof baseBranch !== "string") {
    throw new Error("The event payload has no usable pull request.");
  }
  return { number, baseBranch, isPrivate: property(property(payload, "repository"), "private") !== false };
}

// action/impact.ts
var GRAPH_TIMEOUT_MS = 18e4;
var unknown = (reason) => ({ graph: null, notes: [reason] });
async function loadImpact({ repository, token }, event, fetch) {
  if (event.isPrivate) return unknown("Dependency maps are available for public repositories only.");
  try {
    const { meta, edges, coverage } = await loadRepository(repository, { token, fetch, history: false, signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS) });
    if (coverage.sourceFiles === 0) return unknown("No source file in a language RepoCity can read imports from was found.");
    if (coverage.sourceFilesAnalysed === 0) return unknown("The source files could not be read, so no dependency map was built.");
    const notes = [`Dependencies come from ${meta.defaultBranch} at ${meta.commitSha.slice(0, 7)}, before this change.`];
    if (event.baseBranch !== meta.defaultBranch) notes.push("This pull request targets another branch, so some links may differ.");
    if (coverage.sourceFilesAnalysed < coverage.sourceFiles || coverage.treeTruncated || coverage.filesOmitted > 0) {
      notes.push(`The map covers ${coverage.sourceFilesAnalysed.toLocaleString("en-US")} of at least ${coverage.sourceFiles.toLocaleString("en-US")} source files, so the impact list may be incomplete.`);
    }
    return { graph: createGraph(edges), notes };
  } catch (error) {
    return unknown(`The dependency map could not be built (${error instanceof RepoCityError ? error.code : "unexpected error"}).`);
  }
}

// action/runner.ts
import { randomUUID } from "node:crypto";
import { appendFile } from "node:fs/promises";
function escapeCommand(message) {
  return message.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}
function createRunner(env, write) {
  const command = (name, message) => write(`::${name}::${escapeCommand(message)}
`);
  const append = async (path, text2) => {
    if (path) await appendFile(path, text2, "utf8");
  };
  return {
    mask: (secret) => command("add-mask", secret),
    notice: (message) => command("notice", message),
    warning: (message) => command("warning", message),
    error: (message) => command("error", message),
    setOutput: (name, value) => {
      const delimiter = `repocity_${randomUUID()}`;
      return append(env.GITHUB_OUTPUT, `${name}<<${delimiter}
${value}
${delimiter}
`);
    },
    writeSummary: (markdown) => append(env.GITHUB_STEP_SUMMARY, `${markdown}
`)
  };
}

// action/run.ts
var READ_ONLY_NOTICE = "RepoCity could not comment because the token is read-only, which is normal for pull requests from forks. The report is in the job summary.";
async function publishComment(runner, target, markdown) {
  try {
    runner.notice(`RepoCity comment ${await upsertComment(target, markdown)}.`);
  } catch (error) {
    if (error instanceof GitHubRequestError && error.isForbidden) {
      runner.warning(READ_ONLY_NOTICE);
      await runner.writeSummary(`> ${READ_ONLY_NOTICE}`);
      return;
    }
    const reason = error instanceof GitHubRequestError ? error.message : "The comment request failed.";
    runner.warning(`${reason} The report is in the job summary.`);
  }
}
async function report(runner, { env, fetch }) {
  const config = readConfig(env);
  const event = parseEvent(JSON.parse(await readFile(config.eventPath, "utf8")));
  const { token, repository } = config;
  const pull = await loadPullRequest(repository, event.number, { token, fetch });
  const { graph, notes } = await loadImpact(config, event, fetch);
  const result = analyzePullRequest(pull, graph);
  const linkToCity = config.citySite !== "" && !event.isPrivate;
  const cityUrl = linkToCity ? cityPullUrl(config.citySite, repository, event.number) : null;
  if (linkToCity && cityUrl === null) {
    runner.warning('Input "city-url" must be a plain https address without credentials, query or fragment. The report has no link to the city.');
  }
  const markdown = renderReportMarkdown(pull, result, notes, cityUrl);
  const warnings = result.signals.filter(({ level }) => level === "warn").length;
  await runner.writeSummary(markdown);
  await runner.setOutput("warnings", String(warnings));
  await runner.setOutput("report", markdown);
  if (config.comment) await publishComment(runner, { token, repository, number: event.number, fetch }, markdown);
  if (config.failOnWarn && warnings > 0) {
    runner.error(`RepoCity found ${warnings} warning${warnings === 1 ? "" : "s"}, and fail-on is set to "warn".`);
    return 1;
  }
  return 0;
}
async function run(host) {
  const runner = createRunner(host.env, host.write);
  const token = readToken(host.env);
  if (token !== "") runner.mask(token);
  try {
    return await report(runner, host);
  } catch (error) {
    runner.error(`RepoCity could not create a report. ${error instanceof Error ? error.message : "Unexpected error."}`);
    return 1;
  }
}

// action/main.ts
process.exitCode = await run({
  env: process.env,
  fetch: globalThis.fetch,
  write: (line) => {
    process.stdout.write(line);
  }
});
