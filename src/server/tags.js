// Names that Oro resolves through DI tags: the '@name' keys of actions and conditions
// (actions.yml, workflows, processes.yml: tags oro_action.action / oro_action.condition, attribute
// alias, several names joined by |) and the type names of datagrids.yml (datasource, property,
// filter, action and mass action types: attribute type). A name goes to the class of the tagged
// service. The conditions of Oro\Component\ConfigExpression (and, or, equal, blank ...) are
// registered with the same oro_action.condition tag by ActionBundle, so the tags cover them.
//
// Platform kinds: "tag.<group>" (one name of a tagged service: service, line of the tag) and
// "tag.use" (a '@name' key outside the layout updates, whose @ keys are layout actions).
// Target: {kind: "oroTag", groups: [group, ...] (the first that knows the name wins), name}.
"use strict";
const fs = require("fs");
const path = require("path");
const { readText } = require("./files");
const yaml = require("./yaml");
const { scalarAt } = require("./cursor");
const { isDefFile } = require("./datagrids");

const posix = (f) => f.split(path.sep).join("/");
const TAGS = {
  "oro_action.action": ["action", "alias"],
  "oro_action.condition": ["condition", "alias"],
  "oro_datagrid.datasource": ["datasource", "type"],
  "oro_datagrid.extension.formatter.property": ["property", "type"],
  "oro_filter.extension.orm_filter.filter": ["filter", "type"],
  "oro_search.extension.search_filter.filter": ["search_filter", "type"],
  "oro_datagrid.extension.action.type": ["grid_action", "type"],
  "oro_datagrid.extension.mass_action.type": ["mass_action", "type"],
};
const LABEL = { action: "action", condition: "condition", datasource: "datagrid datasource", property: "datagrid property type",
  filter: "datagrid filter", search_filter: "search datagrid filter", grid_action: "datagrid action type", mass_action: "datagrid mass action type" };
const KEYED = new Set(["action", "condition"]); // the groups written as '@name' keys
const TAGGED = new RegExp("name\\s*:\\s*['\"]?(?:" + Object.keys(TAGS).join("|").replace(/\./g, "\\.") + ")['\"]?\\s*(?:[,}]|$)", "m");
const LAYOUT = /\/Resources\/views\/layouts\//;
const USE = /(['"])@(\w+)\1[ \t]*:(?=\s|$)/g;
const COND = /^(pre_?)?conditions?$/;
const ACT = /actions|^form_init$/;

// ---- reading service files ----
function tagsOf(text, out) {
  const ls = yaml.lines(text);
  const ancs = yaml.allAncestors(ls);
  let pending = null; // a "- name: tag" item waiting for its alias / type line
  const emit = (spec, service, raw, col, line) => {
    raw = raw.trim();
    const q = /^['"]/.test(raw) ? 1 : 0;
    const names = yaml.unquote(raw);
    if (typeof names !== "string") return;
    let off = 0;
    for (const n of names.split("|")) {
      if (n.trim()) out.push({ kind: "tag." + spec[0], name: n.trim(), service, line, character: col + q + off + (n.length - n.trimStart().length), length: n.trim().length });
      off += n.length + 1;
    }
  };
  const inline = (service, value, col, line) => {
    const m = yaml.inlineMap(value, col);
    const spec = m.name && TAGS[yaml.unquote(m.name.value.trim())];
    if (spec && m[spec[1]]) emit(spec, service, m[spec[1]].value, m[spec[1]].col, line);
  };
  ls.forEach((l, i) => {
    const anc = ancs[i].length && /^when@/.test(ancs[i][0]) ? ancs[i].slice(1) : ancs[i];
    if (anc[0] !== "services" || anc.length < 2) return;
    if (anc.length === 2 && l.key === "tags" && l.value.startsWith("[")) {
      const end = l.value.lastIndexOf("]");
      for (const it of yaml.flowItems(l.value.slice(1, end < 0 ? undefined : end), l.valueCol + 1)) inline(anc[1], it.text, it.col, l.line);
      return;
    }
    if (anc.length !== 3 || anc[2] !== "tags") return;
    if (l.dash) pending = null;
    if (l.dash && l.key === null && l.value.startsWith("{")) inline(anc[1], l.value, l.valueCol, l.line);
    else if (l.dash && l.key === "name") pending = TAGS[yaml.unquote(l.value)] || null;
    else if (pending && !l.dash && l.key === pending[1] && l.value) emit(pending, anc[1], l.value, l.valueCol, l.line);
  });
}

function usesOf(text, out) {
  USE.lastIndex = 0;
  let m, line = 0, from = 0, start = 0;
  while ((m = USE.exec(text))) {
    for (let n = text.indexOf("\n", from); n >= 0 && n < m.index; n = text.indexOf("\n", n + 1)) { line++; start = n + 1; }
    from = m.index;
    out.push({ kind: "tag.use", name: m[2], line, character: m.index - start + 1, length: m[2].length + 1 });
  }
}

function indexFile(index, file, text) {
  if (!/\.ya?ml$/.test(file)) return [];
  const out = [];
  if (text.indexOf("tags") >= 0 && TAGGED.test(text)) tagsOf(text, out);
  if ((text.indexOf("'@") >= 0 || text.indexOf("\"@") >= 0) && !LAYOUT.test(posix(file))) usesOf(text, out);
  return out;
}

// ---- cursor ----
const defsOf = (index, group, name) => index.platformDefs("tag." + group, name);
const knownIn = (index, groups, name) => groups.filter((g) => defsOf(index, g, name).length);

// Whether a '@name' key is an action or a condition: the nearest conditions / actions key
// before it (on its line, then among its ancestors) says so.
function keyGroups(ls, idx, prefix) {
  let hit = null, m;
  const re = /(['"]?)(\w+)\1\s*:/g;
  while ((m = re.exec(prefix))) { if (COND.test(m[2])) hit = "condition"; else if (ACT.test(m[2])) hit = "action"; }
  if (!hit && idx >= 0) {
    for (const a of yaml.ancestors(ls, idx).reverse()) {
      if (COND.test(a.key)) { hit = "condition"; break; }
      if (ACT.test(a.key)) { hit = "action"; break; }
    }
  }
  return hit === "condition" ? ["condition", "action"] : ["action", "condition"];
}

function keyTarget(text, pos, index, file) {
  if (LAYOUT.test(posix(file))) return null;
  const line = (text.split("\n")[pos.line] || "").replace(/\r$/, "");
  const sc = scalarAt(line, pos.character, true);
  if (!sc || !sc.quoted || sc.text[0] !== "@" || !/^\s*:(\s|$)/.test(line.slice(sc.start + sc.text.length + 1))) return null;
  const name = sc.text.slice(1);
  if (!knownIn(index, ["action", "condition"], name).length) return null;
  const ls = yaml.lines(text);
  const groups = knownIn(index, keyGroups(ls, ls.findIndex((l) => l.line === pos.line), line.slice(0, sc.start)), name);
  return { kind: "oroTag", groups, name };
}

// The alias of an action / condition tag in a service file: lists the keys that use it.
function aliasTarget(text, pos, index) {
  const line = (text.split("\n")[pos.line] || "").replace(/\r$/, "");
  const tag = /\bname\s*:\s*['"]?(oro_action\.(?:action|condition))['"]?\s*[,}]/.exec(line);
  if (!tag) return null;
  const sc = scalarAt(line, pos.character, true);
  if (!sc || !/\balias\s*:\s*['"]?$/.test(line.slice(0, sc.start))) return null;
  let off = sc.start;
  for (const n of sc.text.split("|")) {
    if (pos.character >= off && pos.character <= off + n.length) {
      const group = TAGS[tag[1]][0];
      return defsOf(index, group, n.trim()).length ? { kind: "oroTag", groups: [group], name: n.trim(), useReferences: true } : null;
    }
    off += n.length + 1;
  }
  return null;
}

// A type value of a datagrid: source.type, columns / properties .*.type, filters.columns.*.type,
// actions / mass_actions .*.type (block or inline map form).
function gridGroups(p, sourceType) {
  const n = p.length;
  if (n === 1 && p[0] === "source") return ["datasource"];
  if (n === 2 && (p[0] === "columns" || p[0] === "properties")) return ["property"];
  if (n === 3 && p[0] === "filters" && p[1] === "columns") return sourceType === "search" ? ["search_filter", "filter"] : ["filter", "search_filter"];
  if (n === 2 && p[0] === "actions") return ["grid_action"];
  if (n === 2 && p[0] === "mass_actions") return ["mass_action"];
  return null;
}

function gridTarget(text, pos, index) {
  const ls = yaml.lines(text);
  const idx = ls.findIndex((l) => l.line === pos.line);
  const l = ls[idx];
  if (!l || l.key === null) return null;
  const anc = yaml.ancestors(ls, idx).map((a) => a.key);
  if (anc[0] !== "datagrids" || anc.length < 2) return null;
  let p = anc.slice(2), v = null;
  if (l.key === "type" && l.value && !l.value.startsWith("{")) v = { value: l.value, col: l.valueCol };
  else if (l.value.startsWith("{")) { v = yaml.inlineMap(l.value, l.valueCol).type; p = p.concat(l.key); }
  if (!v) return null;
  const raw = v.value.trim();
  if (pos.character < v.col || pos.character > v.col + raw.length) return null;
  const name = yaml.unquote(raw);
  let source = null;
  if (p[0] === "filters") {
    const ancs = yaml.allAncestors(ls);
    for (let i = 0; i < ls.length; i++) {
      const a = ancs[i], x = ls[i];
      if (a[0] !== "datagrids" || a[1] !== anc[1]) continue;
      if (a.length === 3 && a[2] === "source" && x.key === "type") source = yaml.unquote(x.value);
      else if (a.length === 2 && x.key === "source" && x.value.startsWith("{")) source = yaml.unquote(((yaml.inlineMap(x.value, 0).type || {}).value || "").trim());
    }
  }
  const groups = gridGroups(p, source);
  const known = groups && typeof name === "string" ? knownIn(index, groups, name) : [];
  return known.length ? { kind: "oroTag", groups: known, name } : null;
}

function target(lang, text, pos, file, index) {
  if (lang !== "yaml" || !index._platform) return null;
  return keyTarget(text, pos, index, file) || (isDefFile(file) ? gridTarget(text, pos, index) : aliasTarget(text, pos, index));
}

// ---- lookups ----
const isOurs = (t) => t && t.kind === "oroTag";
const tagDefs = (index, t) => { for (const g of t.groups) { const d = defsOf(index, g, t.name); if (d.length) return d; } return []; };
const uniq = (list) => { const seen = new Set(); return list.filter((p) => { const k = p.file + ":" + p.line + ":" + p.character; return !seen.has(k) && seen.add(k); }); };
const classAt = (index, d) => { const c = index.classOf(d.service); return { cls: c, at: c ? index.autoload.locate(c) : null }; };

// The class of each tagged service; the tag itself when the class is not found.
function definitions(index, t) {
  if (!isOurs(t)) return null;
  return uniq(tagDefs(index, t).map((d) => classAt(index, d).at || d));
}

// The tags, and for actions and conditions the '@name' keys.
function references(index, t) {
  if (!isOurs(t)) return null;
  const defs = tagDefs(index, t);
  return uniq(defs.concat(t.groups.some((g) => KEYED.has(g)) && defs.length ? index.platformDefs("tag.use", t.name) : []));
}

// First paragraph of the doc comment above the class. The class is found first and the comment
// that ends right above it second: a search for "comment, then class" would start at every comment.
function docOf(file, short) {
  const text = readText(file);
  if (text === null) return "";
  const decl = new RegExp("^[ \\t]*(?:(?:final|abstract|readonly)[ \\t]+)*class[ \\t]+" + short + "\\b", "m").exec(text);
  if (!decl) return "";
  const end = text.lastIndexOf("*/", decl.index);
  // Between the comment and the class: attributes only.
  if (end < 0 || !/^\s*(?:#\[[^\n]*\]\s*)*$/.test(text.slice(end + 2, decl.index))) return "";
  const start = text.lastIndexOf("/**", end);
  if (start < 0 || text.indexOf("*/", start) !== end) return "";
  const out = [];
  for (const raw of text.slice(start + 3, end).split("\n")) {
    const s = raw.replace(/^\s*\*?\s?/, "").trimEnd();
    if (!s.trim()) { if (out.length) break; continue; }
    if (/^\s*@/.test(s) || /^(Usage|Example)s?:/i.test(s)) break;
    out.push(s.trim());
  }
  const doc = out.join(" ");
  return doc.length > 300 ? doc.slice(0, 297) + "..." : doc;
}

function hover(index, t) {
  if (!isOurs(t)) return null;
  const defs = tagDefs(index, t);
  if (!defs.length) return null;
  const rel = (f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r; };
  const group = defs[0].kind.slice(4);
  const lines = ["**" + LABEL[group] + "** `" + (KEYED.has(group) ? "@" : "") + t.name + "`"];
  let doc = "";
  for (const d of defs) {
    const c = classAt(index, d);
    lines.push("- " + (c.cls ? "`" + c.cls + "` — " : "") + "service `" + d.service + "` in `" + rel(d.file) + ":" + (d.line + 1) + "`");
    if (!doc && c.at) doc = docOf(c.at.file, c.cls.split("\\").pop());
  }
  if (doc) lines.push("", doc);
  return lines.join("\n");
}

module.exports = { indexFile, target, definitions, references, hover, docOf };
