import type { ParsedSource, SourceCall, SourceImport, SourceSymbol } from "./types";

const CALL_SKIP = new Set([
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "function",
  "return",
  "new",
  "await",
  "import",
  "from",
  "class",
  "def",
  "elif",
  "with",
  "except",
  "raise",
  "super",
  "typeof",
  "instanceof",
  "void",
  "delete",
  "throw",
  "case",
  "do",
  "try",
  "else",
  "async",
  "func",
  "fn",
  "pub",
]);

/** Pull files, functions, imports, and in-file calls out of one source file. */
export function parseSource(text: string, languageId = "typescript"): ParsedSource {
  const python = languageId === "python" || languageId === "py";
  const symbols = python ? parsePythonSymbols(text) : parseBraceSymbols(text);
  const imports = python ? parsePythonImports(text) : parseJsImports(text);
  const calls = parseCalls(text, symbols, imports);
  return { symbols, imports, calls };
}

export function languageFromFile(file: string): string {
  if (file.endsWith(".py")) {
    return "python";
  }
  if (file.endsWith(".go")) {
    return "go";
  }
  if (file.endsWith(".rs")) {
    return "rust";
  }
  if (file.endsWith(".java")) {
    return "java";
  }
  return "typescript";
}

function parseBraceSymbols(text: string): SourceSymbol[] {
  const found: SourceSymbol[] = [];
  const patterns: Array<{ kind: "function" | "class"; re: RegExp }> = [
    { kind: "function", re: /(?:^|\n)\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+(\w+)/g },
    { kind: "class", re: /(?:^|\n)\s*(?:export\s+)?(?:default\s+)?class\s+(\w+)/g },
    {
      kind: "function",
      re: /(?:^|\n)\s*(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>)/g,
    },
    { kind: "function", re: /(?:^|\n)\s*func\s+(?:\([^)]*\)\s*)?(\w+)/g },
    { kind: "function", re: /(?:^|\n)\s*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)/g },
  ];
  for (const pattern of patterns) {
    pattern.re.lastIndex = 0;
    let match = pattern.re.exec(text);
    while (match) {
      const name = match[1];
      if (name) {
        const nameAt = match.index + match[0].lastIndexOf(name);
        const braceAt = text.indexOf("{", match.index + match[0].length);
        const end =
          braceAt !== -1 && braceAt < match.index + match[0].length + 400
            ? scanBraceEnd(text, braceAt)
            : lineEnd(text, nameAt);
        found.push({ name, kind: pattern.kind, start: nameAt, end });
      }
      match = pattern.re.exec(text);
    }
  }
  return dedupeSymbols(found);
}

function parsePythonSymbols(text: string): SourceSymbol[] {
  const found: SourceSymbol[] = [];
  const re = /^([ \t]*)(?:async\s+)?(def|class)\s+(\w+)/gm;
  let match = re.exec(text);
  while (match) {
    const name = match[3];
    const kind = match[2] === "class" ? "class" : "function";
    if (name) {
      const nameAt = match.index + match[0].lastIndexOf(name);
      found.push({
        name,
        kind,
        start: nameAt,
        end: pythonBlockEnd(text, match.index, match[1]?.length ?? 0),
      });
    }
    match = re.exec(text);
  }
  return dedupeSymbols(found);
}

function parseJsImports(text: string): SourceImport[] {
  const imports: SourceImport[] = [];
  const fromRe = /import\s+(?:type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g;
  let match = fromRe.exec(text);
  while (match) {
    imports.push({
      specifier: match[2] ?? "",
      locals: bindingNames(match[1] ?? ""),
      start: match.index,
    });
    match = fromRe.exec(text);
  }
  const requireRe = /(?:const|let|var)\s+(\w+)\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g;
  match = requireRe.exec(text);
  while (match) {
    imports.push({ specifier: match[2] ?? "", locals: match[1] ? [match[1]] : [], start: match.index });
    match = requireRe.exec(text);
  }
  return imports;
}

function parsePythonImports(text: string): SourceImport[] {
  const imports: SourceImport[] = [];
  const fromRe = /^\s*from\s+(\S+)\s+import\s+([^\n#]+)/gm;
  let match = fromRe.exec(text);
  while (match) {
    imports.push({
      specifier: match[1] ?? "",
      locals: (match[2] ?? "")
        .split(",")
        .map((part) => part.trim().split(/\s+as\s+/).pop()?.trim() ?? "")
        .filter(Boolean),
      start: match.index,
    });
    match = fromRe.exec(text);
  }
  const importRe = /^\s*import\s+([^\n#]+)/gm;
  match = importRe.exec(text);
  while (match) {
    const locals = (match[1] ?? "")
      .split(",")
      .map((part) => part.trim().split(/\s+as\s+/).pop()?.split(".")[0]?.trim() ?? "")
      .filter(Boolean);
    imports.push({ specifier: (match[1] ?? "").trim().split(/\s+/)[0] ?? "", locals, start: match.index });
    match = importRe.exec(text);
  }
  return imports;
}

function parseCalls(text: string, symbols: SourceSymbol[], imports: SourceImport[]): SourceCall[] {
  const known = new Set<string>([
    ...symbols.map((symbol) => symbol.name),
    ...imports.flatMap((item) => item.locals),
  ]);
  const calls: SourceCall[] = [];
  const re = /(?<![\w.])([A-Za-z_]\w*)\s*\(/g;
  let match = re.exec(text);
  while (match) {
    const callee = match[1];
    if (callee && known.has(callee) && !CALL_SKIP.has(callee) && !isInComment(text, match.index)) {
      const caller = symbols.find((symbol) => match && symbol.start < match.index && match.index < symbol.end);
      if (caller && caller.name !== callee) {
        calls.push({ caller: caller.name, callee });
      }
    }
    match = re.exec(text);
  }
  return dedupeCalls(calls);
}

function bindingNames(clause: string): string[] {
  const names: string[] = [];
  const star = clause.match(/\*\s+as\s+(\w+)/);
  if (star?.[1]) {
    names.push(star[1]);
  }
  const named = clause.match(/\{([^}]*)\}/);
  if (named?.[1]) {
    for (const part of named[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name && /^\w+$/.test(name)) {
        names.push(name);
      }
    }
  }
  const def = clause.replace(/\{[^}]*\}/, "").replace(/\*\s+as\s+\w+/, "").trim();
  if (/^\w+$/.test(def)) {
    names.push(def);
  }
  return names;
}

function scanBraceEnd(text: string, openIndex: number): number {
  let depth = 0;
  let quote: string | undefined;
  for (let index = openIndex; index < text.length; index += 1) {
    const char = text[index];
    if (quote) {
      if (char === "\\") {
        index += 1;
        continue;
      }
      if (char === quote) {
        quote = undefined;
      }
      continue;
    }
    if (char === "/" && text[index + 1] === "/") {
      const newline = text.indexOf("\n", index);
      index = newline === -1 ? text.length : newline;
      continue;
    }
    if (char === "/" && text[index + 1] === "*") {
      const close = text.indexOf("*/", index + 2);
      index = close === -1 ? text.length : close + 1;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      quote = char;
      continue;
    }
    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return index + 1;
      }
    }
  }
  return text.length;
}

function pythonBlockEnd(text: string, lineIndex: number, indent: number): number {
  let cursor = text.indexOf("\n", lineIndex);
  if (cursor === -1) {
    return text.length;
  }
  cursor += 1;
  while (cursor < text.length) {
    const next = text.indexOf("\n", cursor);
    const end = next === -1 ? text.length : next;
    const line = text.slice(cursor, end);
    if (line.trim() && !line.trim().startsWith("#") && lineIndent(line) <= indent) {
      return cursor;
    }
    if (next === -1) {
      return text.length;
    }
    cursor = next + 1;
  }
  return text.length;
}

function lineIndent(line: string): number {
  return line.match(/^[ \t]*/)?.[0].length ?? 0;
}

function lineEnd(text: string, index: number): number {
  const newline = text.indexOf("\n", index);
  return newline === -1 ? text.length : newline;
}

function dedupeSymbols(symbols: SourceSymbol[]): SourceSymbol[] {
  const sorted = [...symbols].sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: SourceSymbol[] = [];
  for (const symbol of sorted) {
    if (kept.some((item) => item.name === symbol.name && item.start === symbol.start)) {
      continue;
    }
    kept.push(symbol);
  }
  return kept;
}

function dedupeCalls(calls: SourceCall[]): SourceCall[] {
  const seen = new Set<string>();
  const kept: SourceCall[] = [];
  for (const call of calls) {
    const key = `${call.caller}->${call.callee}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    kept.push(call);
  }
  return kept;
}

function isInComment(text: string, index: number): boolean {
  const lineStart = text.lastIndexOf("\n", index - 1) + 1;
  const before = text.slice(lineStart, index);
  return before.includes("//") || /^\s*#/.test(before);
}
