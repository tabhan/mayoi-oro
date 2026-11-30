// Line-based reading of Symfony service YAML files, keeping positions.
// Not a general YAML parser: it follows keys by indentation, which is how
// service files are written, and reads inline { } maps shallowly.
"use strict";
const php = require("./php");
const { memo } = require("./files");

// The key is group 3, with the blanks before its colon (callers trim it): a blank-eating
// part of its own before the colon would be tried from every place of a long run of blanks.
const KEY = /^(\s*)(-\s+)?("(?:[^"\\]|\\.)*"\s*|'(?:[^']|'')*'\s*|[^\s#'"{[\-][^#]*?|-[^\s#][^#]*?):(?=\s|$)(.*)$/;

function unquote(s) {
  if (s.startsWith('"')) { try { return JSON.parse(s); } catch (e) { return s.slice(1, -1); } }
  if (s.startsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  return s;
}

function stripComment(s) {
  let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === "'" || c === '"') q = c;
    else if (c === "#" && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i);
  }
  return s;
}

// Each meaningful line: {line, indent, key, keyCol, value, valueCol, dash}. The same text
// is read by several modules: the last few results are kept, and must not be changed.
const lines = memo(readLines);
function readLines(text) {
  const out = [];
  const src = text.split("\n");
  let block = -1; // indent of a block scalar's key, while inside it
  for (let i = 0; i < src.length; i++) {
    const raw = src[i].replace(/\r$/, "");
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    const indent = raw.length - raw.trimStart().length;
    if (block >= 0) { if (indent > block) continue; block = -1; }
    const s = stripComment(raw);
    const m = KEY.exec(s);
    if (m) {
      const dash = m[2] ? m[2].length : 0;
      const ind = m[1].length + dash;
      const value = m[4].trim();
      out.push({ line: i, indent: ind, key: unquote(m[3].trim()), keyCol: ind, keyLen: m[3].trim().length,
        value, valueCol: value ? s.indexOf(value, m[1].length + dash + m[3].length) : -1, dash: !!m[2], dashCol: m[1].length });
      if (/^[|>][-+0-9]*$/.test(value)) block = ind;
    } else {
      const d = /^(\s*)(-\s*)?(.*)$/.exec(s);
      const value = d[3].trim();
      out.push({ line: i, indent: d[1].length + (d[2] ? d[2].length : 0), key: null, value,
        valueCol: d[1].length + (d[2] ? d[2].length : 0), dash: !!d[2], dashCol: d[1].length });
    }
  }
  return out;
}

// Ancestor keys of item idx in lines(): [{key, line, ...}] outermost first.
function ancestors(ls, idx) {
  const out = [];
  let cur = ls[idx].dash ? ls[idx].dashCol : ls[idx].indent;
  for (let i = idx - 1; i >= 0 && cur > 0; i--) {
    const l = ls[i];
    if (l.key !== null && l.indent < cur) {
      out.unshift(l);
      cur = l.dash ? l.dashCol : l.indent;
    }
  }
  return out;
}

// Splits a flow map/sequence body shallowly: [{text, col}] relative to start.
function flowItems(s, base) {
  const out = [];
  let depth = 0, q = null, start = 0;
  for (let i = 0; i <= s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === "'" || c === '"') q = c;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") depth--;
    else if ((c === "," && depth === 0) || i === s.length) {
      const t = s.slice(start, i);
      const lead = t.length - t.trimStart().length;
      if (t.trim()) out.push({ text: t.trim(), col: base + start + lead });
      start = i + 1;
    }
  }
  return out;
}

// Inline {key: value} map at col: {key: {value, col}}.
function inlineMap(value, col) {
  const out = {};
  if (!value.startsWith("{")) return out;
  const close = value.lastIndexOf("}");
  for (const it of flowItems(value.slice(1, close < 0 ? undefined : close), col + 1)) {
    const m = /^([^:]+?):\s*(.*)$/.exec(it.text);
    if (m) out[unquote(m[1].trim())] = { value: m[2], col: it.col + it.text.indexOf(m[2], m[1].length) };
  }
  return out;
}

const ATTRS = ["class", "alias", "parent", "decorates", "resource", "namespace", "exclude", "factory"];

// Ancestors of every line in one pass (a stack of key lines); kept per result of lines().
const ancestorsOf = new WeakMap();
function allAncestors(ls) {
  if (ancestorsOf.has(ls)) return ancestorsOf.get(ls);
  const out = [], stack = [];
  ancestorsOf.set(ls, out);
  for (const l of ls) {
    const cur = l.dash ? l.dashCol : l.indent;
    while (stack.length && stack[stack.length - 1].indent >= cur) stack.pop();
    // A key line of a sequence item (- key:) is only an ancestor of deeper lines.
    out.push(stack.map((s) => s.key));
    if (l.key !== null) stack.push(l);
  }
  return out;
}

const REF = /(?:^|[\s,\[{'"])@([?!]?)([\w.\\:-]*[\w\\])|!service\s+([\w.\\-]+)/g;

// Service, parameter and prototype definitions plus service and parameter references.
function parse(text) {
  const ls = lines(text);
  const ancs = allAncestors(ls);
  const defs = [], refs = [];
  let owner = null; // the service being defined
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    const anc = ancs[i];
    const top = anc.length && /^when@/.test(anc[0]) ? anc.slice(1) : anc;
    if (l.key !== null && !l.dash && top.length === 1 && top[0] === "services" && l.key !== "_defaults" && l.key !== "_instanceof") {
      const d = { type: "service", id: l.key, line: l.line, character: l.keyCol, length: l.keyLen };
      const v = l.value;
      if (/^['"]?@/.test(v)) d.alias = unquote(v).replace(/^@/, "");
      else if (v.startsWith("{")) {
        const m = inlineMap(v, l.valueCol);
        for (const k of ATTRS) if (m[k]) d[k] = k === "exclude" ? listOf(m[k].value.trim()) : unquote(m[k].value.trim());
        for (const k of ["alias", "parent", "decorates"]) {
          if (m[k]) refs.push({ type: "service", id: d[k].replace(/^@/, ""), line: l.line, character: m[k].col, length: m[k].value.trim().length });
        }
      }
      defs.push(d);
      owner = d;
    } else if (l.key !== null && !l.dash && top.length === 1 && top[0] === "parameters") {
      defs.push({ type: "parameter", id: l.key, line: l.line, character: l.keyCol, length: l.keyLen });
    } else if (owner && l.key !== null && top.length === 2 && top[0] === "services" && top[1] === owner.id && ATTRS.includes(l.key)) {
      if (l.key === "exclude") owner.exclude = listOf(l.value);
      else if (l.value && !l.value.startsWith("[") && !l.value.startsWith("{")) owner[l.key] = unquote(l.value);
      else if (l.key === "factory") owner.factory = l.value;
    } else if (owner && l.key === null && l.dash && top.length === 3 && top[0] === "services" && top[1] === owner.id && top[2] === "exclude") {
      (owner.exclude = owner.exclude || []).push(unquote(l.value));
    }
    const v = l.value || "";
    let m;
    REF.lastIndex = 0;
    while ((m = REF.exec(v))) {
      const id = m[2] || m[3];
      if (!id || v[m.index + (m[0][0] === "@" ? 1 : m[0].indexOf("@") + 1)] === "@") continue;
      const off = m.index + m[0].lastIndexOf(id);
      refs.push({ type: "service", id, line: l.line, character: l.valueCol + off, length: id.length });
    }
    for (const pm of v.matchAll(/%([^%\s'"]+)%/g)) {
      refs.push({ type: "parameter", id: pm[1], line: l.line, character: l.valueCol + pm.index + 1, length: pm[1].length });
    }
    if (l.key !== null && top.length === 2 && top[0] === "services" && ["alias", "parent", "decorates"].includes(l.key) && l.value) {
      const id = unquote(l.value).replace(/^@/, "");
      refs.push({ type: "service", id, line: l.line, character: l.valueCol, length: l.value.length });
    }
  }
  // Prototypes: an id ending in \ with a resource (or a namespace key).
  for (const d of defs) {
    if (d.type !== "service") continue;
    if (d.resource && (d.id.endsWith("\\") || d.namespace)) {
      d.type = "prototype";
      d.namespace = php.normalize(d.namespace || d.id);
    } else if (!d.alias && !d.class && php.isClassName(d.id)) d.class = php.normalize(d.id);
    if (d.class) d.class = php.normalize(d.class);
  }
  return { defs, refs };
}

// A scalar or a [a, b] flow list as an array of strings ([] when empty).
function listOf(v) {
  if (!v) return [];
  if (v.startsWith("[")) return flowItems(v.slice(1, v.lastIndexOf("]") < 0 ? undefined : v.lastIndexOf("]")), 0).map((i) => unquote(i.text));
  return [unquote(v)];
}

module.exports = { parse, lines, ancestors, allAncestors, unquote, flowItems, inlineMap, listOf };
