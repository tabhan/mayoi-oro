// Oro datagrids: definitions (Resources/config/oro/datagrids.yml and the
// layout themes' config/datagrids.yml), the names that use them, and the
// cursor targets, lookups and hover that follow from that.
// Platform kinds: "datagrid" (a definition) and "datagrid.extends" (an extends value).
"use strict";
const fs = require("fs");
const path = require("path");
const yaml = require("./yaml");
const { scalarAt } = require("./cursor");

const posix = (f) => f.split(path.sep).join("/");
const DEF_FILE = /\/Resources\/(config\/oro|views\/layouts\/[^/]+\/config)\/datagrids\.yml$/;
const LAYOUT_FILE = /\/Resources\/views\/layouts\/.+\.ya?ml$/;

const isDefFile = (f) => DEF_FILE.test(posix(f));

// Layout theme grid files of the bundles: Resources/views/layouts/<theme>/config/datagrids.yml.
function extraFiles(index, discovered) {
  const out = [];
  for (const b of discovered.bundles || []) {
    const base = path.join(b.dir, "Resources/views/layouts");
    let themes;
    try { themes = fs.readdirSync(base, { withFileTypes: true }); } catch (e) { continue; }
    for (const t of themes) {
      const f = path.join(base, t.name, "config/datagrids.yml");
      if (t.isDirectory() && fs.existsSync(f)) out.push(f);
    }
  }
  return out;
}

// Grid definitions and extends values of one datagrids file.
function indexFile(index, file, text) {
  if (!isDefFile(file) || !/^datagrids\s*:/m.test(text)) return [];
  const ls = yaml.lines(text);
  const ancs = yaml.allAncestors(ls);
  const out = [];
  let current = null;
  ls.forEach((l, i) => {
    if (l.key === null || l.dash) return;
    const anc = ancs[i];
    if (anc.length === 1 && anc[0] === "datagrids") {
      current = { kind: "datagrid", name: l.key, line: l.line, character: l.keyCol, length: l.keyLen };
      out.push(current);
    } else if (anc.length === 2 && anc[0] === "datagrids" && l.key === "extends" && l.value && current) {
      const name = yaml.unquote(l.value);
      const q = /^['"]/.test(l.value) ? 1 : 0;
      current.extends = name;
      out.push({ kind: "datagrid.extends", name, line: l.line, character: l.valueCol + q, length: name.length });
    }
  });
  return out;
}

const known = (index, name) => index.platformDefs("datagrid", name).length > 0;

function usageFile(file) { return LAYOUT_FILE.test(posix(file)) && !isDefFile(file); }

// Grid names in strings of Twig and PHP, and in values of layout YAML.
function usages(index, text, file) {
  if (isDefFile(file) || !index._platform || !index._platform.has("datagrid")) return [];
  const yml = /\.ya?ml$/.test(file);
  const re = yml ? /(['"]?)([\w][\w.\-]*)\1(?![\w.\-])(?!\s*:(?:\s|$))/g : /(['"])([\w][\w.\-]*)\1/g;
  const out = [];
  const lines = text.split("\n");
  for (let line = 0; line < lines.length; line++) {
    let l = lines[line];
    if (!yml && l.indexOf("'") < 0 && l.indexOf('"') < 0) continue;
    if (yml) l = l.replace(/(^|\s)#.*$/, "$1");
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(l))) {
      if (!known(index, m[2])) continue;
      out.push({ type: "datagrid", id: m[2], line, character: m.index + m[1].length, length: m[2].length });
    }
  }
  return out;
}

// In a datagrids file: a grid's name key (its definition: lists the uses) or an extends value.
function inFile(text, pos) {
  const ls = yaml.lines(text);
  const idx = ls.findIndex((l) => l.line === pos.line);
  const l = ls[idx];
  if (!l || l.key === null) return null;
  const anc = yaml.ancestors(ls, idx).map((a) => a.key);
  const onKey = pos.character >= l.keyCol && pos.character <= l.keyCol + l.keyLen;
  if (onKey && !l.dash && anc.length === 1 && anc[0] === "datagrids") return { kind: "datagrid", name: l.key, useReferences: true };
  if (!onKey && l.key === "extends" && l.value && anc.length === 2 && anc[0] === "datagrids"
    && pos.character >= l.valueCol && pos.character <= l.valueCol + l.value.length) return { kind: "datagrid", name: yaml.unquote(l.value) };
  return null;
}

// Grids replace a default target only where nothing else claims the string.
function target(lang, text, pos, file, index, base) {
  if (lang === "yaml" && isDefFile(file)) {
    const t = inFile(text, pos);
    if (t) return t;
  }
  if (lang === "xml") return null;
  let name = null;
  if (base && base.kind === "maybeService") {
    if (index.service(base.id).length || index.param(base.id).length || index.route(base.id).length) return null;
    name = base.id;
  } else if (!base && (lang === "twig" || lang === "php")) {
    const sc = scalarAt((text.split("\n")[pos.line] || "").replace(/\r$/, ""), pos.character, false);
    if (sc && sc.quoted) name = sc.text;
  }
  return name && known(index, name) ? { kind: "datagrid", name } : null;
}

const isGrid = (t) => t && t.kind === "datagrid";

function definitions(index, t) {
  return isGrid(t) ? index.platformDefs("datagrid", t.name) : null;
}

// Definitions, extends values and uses; each place once.
async function references(index, t) {
  if (!isGrid(t)) return null;
  const u = await index.usages();
  const all = index.platformDefs("datagrid", t.name).concat(index.platformDefs("datagrid.extends", t.name),
    u.list.filter((x) => x.type === "datagrid" && x.id === t.name));
  const seen = new Set();
  return all.filter((p) => { const k = p.file + ":" + p.line + ":" + p.character; return !seen.has(k) && seen.add(k); });
}

function hover(index, t) {
  if (!isGrid(t)) return null;
  const defs = index.platformDefs("datagrid", t.name);
  if (!defs.length) return null;
  const rel = (f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r; };
  const lines = ["**datagrid** `" + t.name + "`"];
  for (const d of defs) lines.push("- `" + rel(d.file) + ":" + (d.line + 1) + "`" + (d.extends ? " extends `" + d.extends + "`" : ""));
  // The extends chain, one level at a time.
  const seen = new Set([t.name]);
  let level = [t.name];
  const chain = [];
  while (level.length && chain.length < 20) {
    const next = [];
    for (const n of level) for (const d of index.platformDefs("datagrid", n)) {
      if (d.extends && !seen.has(d.extends)) { seen.add(d.extends); next.push(d.extends); }
    }
    if (next.length) chain.push(next.map((n) => "`" + n + "`").join(" | "));
    level = next;
  }
  if (chain.length) lines.push("", "Extends: " + chain.join(" → "));
  return lines.join("\n");
}

module.exports = { extraFiles, indexFile, usageFile, usages, target, definitions, references, hover, isDefFile };
