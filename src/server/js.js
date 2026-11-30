// JavaScript module names: the string under the cursor that names a module
// (import / export ... from, import(), require(), the dependency list of an
// AMD define or require) and the file a name stands for by Node's rules.
"use strict";
const fs = require("fs");
const path = require("path");
const { scalarAt } = require("./cursor");
const { lineStarts } = require("./text");

// The quoted string around the cursor: {text, line, character (of its first
// character), before (the source in front of its quote)}, or null.
function stringAt(text, pos) {
  const starts = lineStarts(text);
  if (pos.line >= starts.length) return null;
  const a = starts[pos.line];
  const b = text.indexOf("\n", a);
  const s = scalarAt(text.slice(a, b < 0 ? text.length : b), pos.character, false);
  if (!s || !s.quoted) return null;
  const q = a + s.start - 1;
  return { text: s.text, line: pos.line, character: s.start, before: text.slice(Math.max(0, q - 6000), q) };
}

const STR = "(?:'[^'\\n]*'|\"[^\"\\n]*\")";
// Whitespace and comments; each comment matches in one way only, so that a failed match stays cheap.
const SKIP = "(?:\\s|//[^\\n]*(?=\\n|$)|/\\*(?:[^*]|\\*(?!/))*\\*/)*";
const ITEMS = "(?:" + STR + SKIP + "," + SKIP + ")";
// from 'x', import 'x', import('x'), require('x')
const DIRECT = /(?<![.\w$])(?:from|import|(?:import|require)\s*\()\s*$/;
// define(['a', 'x'], ...), define('name', ['x'], ...), require(['x'], ...)
const LIST = new RegExp("(?<![.\\w$])(?:define|require|requirejs)\\s*\\(" + SKIP + ITEMS + "?\\[" + SKIP + ITEMS + "*$");

// {kind: "jsModule", name} for a module name under the cursor, or null.
function target(text, pos) {
  const s = stringAt(text, pos);
  if (!s || !s.text || /\s/.test(s.text)) return null;
  return DIRECT.test(s.before) || LIST.test(s.before) ? { kind: "jsModule", name: s.text } : null;
}

const FILE = ["", ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".json"];
const INDEX = ["/index.js", "/index.mjs", "/index.ts"];
function isFile(p) { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }
function pick(base, exts) { for (const e of exts) if (isFile(base + e)) return base + e; return null; }
// As Node does: the file, then the folder's package entry, then its index.
function load(base) { return pick(base, FILE) || entry(base) || pick(base, INDEX); }

// The entry of a package folder: its package.json's main or module.
function entry(dir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    for (const k of ["main", "module"]) {
      const f = typeof j[k] === "string" ? pick(path.join(dir, j[k]), FILE.concat(INDEX)) : null;
      if (f) return f;
    }
  } catch (e) { /* no package.json */ }
  return null;
}

// The file of a module name imported by the file from, or null: a relative
// path, else node_modules from the file's folder up to the project root.
// Loader prefixes (text!x) and queries (x?raw) are dropped.
function resolve(root, name, from) {
  name = name.replace(/^(?:[\w-]+!)+/, "").replace(/[?#].*$/, "");
  if (!name || !from || name.startsWith("/")) return null;
  if (/^\.\.?(\/|$)/.test(name)) {
    return load(path.resolve(path.dirname(from), name));
  }
  for (let d = path.dirname(from); ; d = path.dirname(d)) {
    const f = load(path.join(d, "node_modules", name));
    if (f) return f;
    if (d === root || path.dirname(d) === d) return null;
  }
}

module.exports = { stringAt, target, resolve };
