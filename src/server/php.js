// Minimal PHP source reading: namespace, use imports, class names.
"use strict";

const MAX_USE = 2000; // a use statement is shorter

const FQCN = /^\\?[A-Za-z_\x80-\uffff][\w\x80-\uffff]*(\\[A-Za-z_\x80-\uffff][\w\x80-\uffff]*)+$/;

// A string that reads as a namespaced class name (Foo\Bar, \Foo\Bar).
function isClassName(s) { return FQCN.test(s); }

function normalize(name) { return name.replace(/^\\/, "").replace(/\\\\/g, "\\"); }

// namespace and use map of a PHP file's text.
function imports(text) {
  const decl = text.search(/^[^\n*/#]*?\b(class|interface|trait|enum)\s+\w/m);
  if (decl > 0) text = text.slice(0, decl); // `use` inside a class body is a trait
  // Blanks, not \s, at the start of a line: \s would run over every empty line below it.
  const ns = (/^[ \t]*namespace[ \t]+([\w\\]+)\s*[;{]/m.exec(text) || [])[1] || "";
  const uses = new Map();
  const re = /^[ \t]*use[ \t]+(?!function\b|const\b)/gm;
  let m;
  while ((m = re.exec(text))) {
    // Up to the semicolon, which a statement has within a few lines.
    const rest = text.slice(re.lastIndex, re.lastIndex + MAX_USE), end = rest.indexOf(";");
    if (end < 0) continue;
    const body = rest.slice(0, end).trim();
    re.lastIndex += end;
    const group = /^([\w\\]+)\\\{([^}]*)\}$/.exec(body);
    const items = group ? group[2].split(",").map((s) => group[1] + "\\" + s.trim()) : body.split(",");
    for (const it of items) {
      const p = /^\\?([\w\\]+)(?:\s+as\s+(\w+))?$/.exec(it.trim());
      if (p) uses.set((p[2] || p[1].split("\\").pop()).toLowerCase(), p[1]);
    }
  }
  return { ns, uses };
}

// Fully qualified name of a class reference as written in a file.
function qualify(name, ctx) {
  if (name.startsWith("\\")) return name.slice(1);
  const [head, ...rest] = name.split("\\");
  const u = ctx.uses.get(head.toLowerCase());
  if (u) return [u].concat(rest).join("\\");
  return ctx.ns ? ctx.ns + "\\" + name : name;
}

// {line, character, end} of the declaration of class short in text, or null.
function findDeclaration(text, short) {
  const re = new RegExp("^[^\\n*/#]*?\\b(?:class|interface|trait|enum)\\s+(" + short.replace(/[^\w\x80-\uffff]/g, "") + ")(?![\\w\\x80-\\uffff])", "m");
  const m = re.exec(text);
  return m ? posOf(text, m.index + m[0].length - short.length, short.length) : null;
}

function findMethod(text, name) {
  const re = new RegExp("(?<=\\bfunction\\s+&?\\s*)" + name.replace(/[^\w]/g, "") + "(?=\\s*\\()", "i");
  const m = re.exec(text);
  return m ? posOf(text, m.index, m[0].length) : null;
}

function posOf(text, offset, len) {
  let line = 0, last = -1;
  for (let i = text.indexOf("\n"); i !== -1 && i < offset; i = text.indexOf("\n", i + 1)) { line++; last = i; }
  return { line, character: offset - last - 1, length: len };
}

// The parent class of the class declared in text, qualified, or null.
function parentOf(text, short) {
  const m = new RegExp("\\bclass\\s+" + short + "\\b[^{]*?\\bextends\\s+([\\w\\\\]+)").exec(text);
  return m ? qualify(m[1], imports(text)) : null;
}

// Traits used inside class bodies of text, qualified.
function traitsOf(text) {
  const body = text.slice(Math.max(0, text.search(/\b(class|trait|enum)\s+\w/)));
  const ctx = imports(text);
  const out = [];
  const re = /^[ \t]*use[ \t]+/gm;
  while (re.exec(body)) {
    // Up to the ";" or "{" that ends the names, which is near.
    const rest = body.slice(re.lastIndex, re.lastIndex + MAX_USE), end = rest.search(/[;{]/);
    if (end < 0 || !/^[\w\\\s,]+$/.test(rest.slice(0, end))) continue;
    for (const n of rest.slice(0, end).split(",")) if (n.trim()) out.push(qualify(n.trim(), ctx));
    re.lastIndex += end;
  }
  return out;
}

module.exports = { traitsOf, isClassName, normalize, imports, qualify, findDeclaration, findMethod, parentOf, posOf };
