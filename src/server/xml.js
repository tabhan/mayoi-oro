// Tag scanning of Symfony service XML files, keeping positions.
"use strict";
const php = require("./php");
const { lineStarts, positionAt } = require("./text");
const { memo } = require("./files");

const ATTR = /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

function decode(s) {
  return s.replace(/&#(x[0-9a-f]+|\d+);/gi, (m, e) => {
    const n = e[0].toLowerCase() === "x" ? parseInt(e.slice(1), 16) : parseInt(e, 10);
    return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  }).replace(/&(lt|gt|amp|quot|apos);/gi, (m, e) => ({ lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" })[e.toLowerCase()]);
}

const TAG = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/y;
// What is no element, with where it ends: each is skipped with one search, and one that
// never ends takes the rest of the text (a pattern would look for its end from every "<").
const SKIP = [["<!--", "-->"], ["<![CDATA[", "]]>"], ["<?", "?>"], ["<!", ">"]];

// Every element tag: {name, attrs: {k: {value, offset, length}}, offset, end, parent, close, selfClose}.
// The same text is read by several modules: the last few results are kept, and must not be changed.
const tags = memo(readTags);
function readTags(text) {
  const out = [], stack = [];
  const open = new Set(); // what has no end from here on: not searched for again
  for (let i = text.indexOf("<"); i >= 0; i = text.indexOf("<", i)) {
    const skip = SKIP.find((x) => text.startsWith(x[0], i));
    if (skip) {
      const end = open.has(skip) ? -1 : text.indexOf(skip[1], i + skip[0].length);
      // One that never ends (a comment being typed) hides nothing: the tags after it are read.
      if (end < 0) { open.add(skip); i += skip[0].length; continue; }
      i = end + skip[1].length;
      continue;
    }
    TAG.lastIndex = i;
    const m = TAG.exec(text);
    if (!m) { i++; continue; }
    i += m[0].length;
    if (m[1]) {
      const last = out[out.length - 1];
      if (last && !last.close && last.name === m[2] && !last.selfClose) { last.text = decode(text.slice(last.end, m.index).trim()); last.textEnd = true; }
      const j = stack.lastIndexOf(m[2]);
      if (j >= 0) stack.length = j;
      out.push({ name: m[2], close: true, offset: m.index, end: m.index + m[0].length, attrs: {} });
      continue;
    }
    const attrs = {};
    const base = m.index + 1 + m[2].length;
    let a;
    ATTR.lastIndex = 0;
    while ((a = ATTR.exec(m[3]))) {
      const raw = a[3] !== undefined ? a[3] : a[4];
      attrs[a[1]] = { value: decode(raw), offset: base + a.index + a[0].length - raw.length - 1, length: raw.length };
    }
    out.push({ name: m[2], attrs, offset: m.index, end: m.index + m[0].length, parent: stack[stack.length - 1] || null,
      depth: stack.length, selfClose: !!m[4] });
    if (!m[4]) stack.push(m[2]);
  }
  return out;
}

function parse(text) {
  const st = lineStarts(text);
  const at = (o, len) => Object.assign(positionAt(st, o), { length: len });
  const defs = [], refs = [];
  const all = tags(text);
  for (let i = 0; i < all.length; i++) {
    const t = all[i];
    if (t.close) continue;
    const A = t.attrs;
    if (t.name === "service" && t.parent === "services" && A.id) {
      const d = Object.assign({ type: "service", id: A.id.value }, at(A.id.offset, A.id.length));
      for (const k of ["class", "alias", "parent", "decorates"]) if (A[k]) d[k] = A[k].value;
      if (!d.class && !d.alias && php.isClassName(d.id)) d.class = d.id;
      if (d.class) d.class = php.normalize(d.class);
      defs.push(d);
    } else if (t.name === "prototype" && A.namespace && A.resource) {
      defs.push(Object.assign({ type: "prototype", id: A.namespace.value, namespace: php.normalize(A.namespace.value),
        resource: A.resource.value, exclude: excludesOf(all, i) }, at(A.namespace.offset, A.namespace.length)));
    } else if (t.name === "parameter" && t.parent === "parameters" && t.depth === 2 && A.key) {
      defs.push(Object.assign({ type: "parameter", id: A.key.value }, at(A.key.offset, A.key.length)));
    }
    if (t.name !== "parameter" || t.parent !== "parameters") {
      for (const a of Object.values(A)) {
        for (const pm of a.value.matchAll(/%([^%\s]+)%/g)) {
          refs.push(Object.assign({ type: "parameter", id: pm[1] }, at(a.offset + pm.index + 1, pm[1].length)));
        }
      }
    }
    for (const k of ["alias", "parent", "decorates"]) {
      if (t.name === "service" && A[k]) refs.push(Object.assign({ type: "service", id: A[k].value }, at(A[k].offset, A[k].length)));
    }
    if (A.type && A.type.value === "service" && A.id && t.name !== "service") {
      refs.push(Object.assign({ type: "service", id: A.id.value.replace(/^@/, "") }, at(A.id.offset, A.id.length)));
    }
    if ((t.name === "factory" || t.name === "configurator") && A.service) {
      refs.push(Object.assign({ type: "service", id: A.service.value }, at(A.service.offset, A.service.length)));
    }
  }
  return { defs, refs };
}

// exclude="..." and <exclude> children of the prototype tag at index i.
function excludesOf(all, i) {
  const t = all[i], out = [];
  if (t.attrs.exclude) out.push(t.attrs.exclude.value);
  if (t.selfClose) return out;
  for (let j = i + 1; j < all.length && !(all[j].close && all[j].name === t.name); j++) {
    if (all[j].name === "exclude" && !all[j].close && all[j].textEnd) out.push(all[j].text);
  }
  return out;
}

// The tag and attribute under offset: {tag, attr, value, tags, index} or null.
function attributeAt(text, offset) {
  const all = tags(text);
  for (let i = 0; i < all.length; i++) {
    const t = all[i];
    if (offset < t.offset || offset > t.end) continue;
    for (const [k, a] of Object.entries(t.attrs)) {
      if (offset >= a.offset && offset <= a.offset + a.length) return { tag: t, attr: k, value: a.value, tags: all, index: i };
    }
    return { tag: t, attr: null, tags: all, index: i };
  }
  return null;
}

// The nearest enclosing open <service> of tag index i.
function enclosingService(all, i) {
  let depth = all[i].depth;
  for (let j = i - 1; j >= 0; j--) {
    const t = all[j];
    if (t.close) continue;
    if (t.depth < depth) {
      if (t.name === "service") return t;
      depth = t.depth;
    }
  }
  return null;
}

module.exports = { parse, tags, attributeAt, enclosingService, decode };
