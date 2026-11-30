// Oro operations and action groups (Resources/config/oro/actions.yml): definitions,
// the names that use them, and the cursor targets, lookups and hover that follow.
// Platform kinds: "operation" and "action_group" (definitions), "operation.ref"
// (extends / substitute_operation values) and "action_group.ref" (action_group values and
// action_groups lists). `replace:` lists option names, not operations, so it is not followed.
"use strict";
const path = require("path");
const yaml = require("./yaml");
const { scalarAt } = require("./cursor");

const posix = (f) => f.split(path.sep).join("/");
const ACTIONS_FILE = /\/Resources\/config\/oro\/actions\.yml$/;
const isActionsFile = (f) => ACTIONS_FILE.test(posix(f));

const OP_REF_KEYS = new Set(["extends", "substitute_operation"]);
const LIST_KINDS = { datagrids: "datagrid", exclude_datagrids: "datagrid", routes: "route", exclude_routes: "route", action_groups: "action_group" };
// Names too common in Twig and PHP strings to be operation targets there (DELETE, UPDATE, CLONE).
const ALL_CAPS = /^[A-Z_]+$/;

// Values of one line that name something: [{text, col}], with the key the list belongs to.
// anc: ancestor keys of the line. A value is a scalar or [a, b] after a list key, a dash item
// under a list key, or the value of a single-name key.
function valuesOf(l, anc) {
  const items = (v, col) => {
    if (v.startsWith("[")) {
      const end = v.lastIndexOf("]");
      return yaml.flowItems(v.slice(1, end < 0 ? undefined : end), col + 1);
    }
    return [{ text: v, col }];
  };
  const clean = (it) => {
    const q = /^['"]/.test(it.text) ? 1 : 0;
    return { text: yaml.unquote(it.text), col: it.col + q };
  };
  const top = anc[0];
  if (top !== "operations" && top !== "action_groups") return null;
  if (l.key === null && l.dash && l.value && anc.length >= 2 && LIST_KINDS[anc[anc.length - 1]]) {
    const key = anc[anc.length - 1];
    if (top !== "operations" || anc.length !== 3) return null;
    return { key, kind: LIST_KINDS[key], list: items(l.value, l.valueCol).map(clean) };
  }
  if (l.key === null || !l.value) return null;
  if (top === "operations" && anc.length === 2 && LIST_KINDS[l.key] && !l.dash) {
    return { key: l.key, kind: LIST_KINDS[l.key], list: items(l.value, l.valueCol).map(clean) };
  }
  if (top === "operations" && anc.length === 2 && OP_REF_KEYS.has(l.key)) {
    return { key: l.key, kind: "operation", list: [clean({ text: l.value, col: l.valueCol })] };
  }
  if (l.key === "action_group" && anc.length >= 2) {
    return { key: l.key, kind: "action_group", list: [clean({ text: l.value, col: l.valueCol })] };
  }
  return null;
}

const NAME = /^[\w][\w.\-]*$/;

// Definitions and references of one actions.yml.
function indexFile(index, file, text) {
  if (!isActionsFile(file) || !/^(operations|action_groups)\s*:/m.test(text)) return [];
  const ls = yaml.lines(text);
  const ancs = yaml.allAncestors(ls);
  const out = [];
  let current = null;
  ls.forEach((l, i) => {
    const anc = ancs[i];
    if (l.key !== null && !l.dash && anc.length === 1 && (anc[0] === "operations" || anc[0] === "action_groups")) {
      current = { kind: anc[0] === "operations" ? "operation" : "action_group", name: l.key, line: l.line, character: l.keyCol, length: l.keyLen };
      out.push(current);
      return;
    }
    const v = valuesOf(l, anc);
    if (!v) {
      // Inline map: '@run_action_group': {action_group: name}
      const m = l.value && /\baction_group\s*:\s*(['"]?)([\w][\w.\-]*)\1/.exec(l.value);
      if (m && anc.length >= 2 && l.value.startsWith("{")) {
        out.push({ kind: "action_group.ref", name: m[2], line: l.line, character: l.valueCol + m.index + m[0].indexOf(m[2]), length: m[2].length });
      }
      return;
    }
    if (v.kind === "datagrid" || v.kind === "route") return;
    for (const it of v.list) {
      if (!NAME.test(it.text)) continue;
      out.push({ kind: v.kind + ".ref", name: it.text, line: l.line, character: it.col, length: it.text.length });
      if (current && current.kind === "operation" && v.key === "extends") current.extends = it.text;
      if (current && current.kind === "operation" && v.key === "substitute_operation") current.substitute = it.text;
    }
  });
  return out;
}

const known = (index, kind, name) => index.platformDefs(kind, name).length > 0;

// Quoted strings in Twig and PHP that equal an operation or an action group.
function usages(index, text, file) {
  if (!/\.(twig|php)$/.test(file) || !index._platform) return [];
  const hasOp = index._platform.has("operation"), hasGroup = index._platform.has("action_group");
  if (!hasOp && !hasGroup) return [];
  const out = [];
  const lines = text.split("\n");
  const re = /(['"])([\w][\w.\-]*)\1/g;
  for (let line = 0; line < lines.length; line++) {
    const l = lines[line];
    if (l.indexOf("'") < 0 && l.indexOf('"') < 0) continue;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(l))) {
      if (ALL_CAPS.test(m[2])) continue;
      for (const type of ["operation", "action_group"]) {
        if (known(index, type, m[2])) out.push({ type, id: m[2], line, character: m.index + 1, length: m[2].length });
      }
    }
  }
  return out;
}

// What the cursor is on in an actions.yml: a definition key (lists the uses), or a name.
function inFile(text, pos) {
  const ls = yaml.lines(text);
  const idx = ls.findIndex((l) => l.line === pos.line);
  const l = ls[idx];
  if (!l) return null;
  const anc = yaml.ancestors(ls, idx).map((a) => a.key);
  if (l.key !== null && !l.dash && anc.length === 1 && (anc[0] === "operations" || anc[0] === "action_groups")
    && pos.character >= l.keyCol && pos.character <= l.keyCol + l.keyLen) {
    return { kind: anc[0] === "operations" ? "operation" : "action_group", name: l.key, useReferences: true };
  }
  const v = valuesOf(l, anc);
  if (v) {
    const it = v.list.find((x) => pos.character >= x.col && pos.character <= x.col + x.text.length);
    if (!it || !NAME.test(it.text)) return null;
    return v.kind === "route" ? { kind: "route", id: it.text } : { kind: v.kind, name: it.text };
  }
  // Inline map: '@run_action_group': {action_group: name}
  const line = (text.split("\n")[pos.line] || "").replace(/\r$/, "");
  const sc = scalarAt(line, pos.character, true);
  if (sc && anc.length >= 2 && /\baction_group\s*:\s*['"]?$/.test(line.slice(0, sc.start)) && NAME.test(sc.text)) return { kind: "action_group", name: sc.text };
  return null;
}

// Operation and action group names in Twig and PHP strings; the rest of the string meanings win.
function target(lang, text, pos, file, index, base) {
  if (lang === "yaml" && isActionsFile(file)) return inFile(text, pos);
  if (lang !== "twig" && lang !== "php") return null;
  let name = null;
  if (base && base.kind === "maybeService") {
    if (index.service(base.id).length || index.param(base.id).length || index.route(base.id).length) return null;
    name = base.id;
  } else if (!base && lang === "twig") {
    const sc = scalarAt((text.split("\n")[pos.line] || "").replace(/\r$/, ""), pos.character, false);
    if (sc && sc.quoted) name = sc.text;
  }
  if (!name || ALL_CAPS.test(name)) return null;
  if (known(index, "operation", name)) return { kind: "operation", name };
  if (known(index, "action_group", name)) return { kind: "action_group", name };
  return null;
}

const isOurs = (t) => t && (t.kind === "operation" || t.kind === "action_group");

function definitions(index, t) {
  return isOurs(t) ? index.platformDefs(t.kind, t.name) : null;
}

// Definitions, the extends / substitute_operation / action_group values, and uses in Twig and PHP.
async function references(index, t) {
  if (!isOurs(t)) return null;
  const u = await index.usages();
  const all = index.platformDefs(t.kind, t.name).concat(index.platformDefs(t.kind + ".ref", t.name),
    u.list.filter((x) => x.type === t.kind && x.id === t.name));
  const seen = new Set();
  return all.filter((p) => { const k = p.file + ":" + p.line + ":" + p.character; return !seen.has(k) && seen.add(k); });
}

function hover(index, t) {
  if (!isOurs(t)) return null;
  const defs = index.platformDefs(t.kind, t.name);
  if (!defs.length) return null;
  const rel = (f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r; };
  const lines = ["**" + (t.kind === "operation" ? "operation" : "action group") + "** `" + t.name + "`"];
  for (const d of defs) {
    lines.push("- `" + rel(d.file) + ":" + (d.line + 1) + "`" + (d.extends ? " extends `" + d.extends + "`" : "")
      + (d.substitute ? " substitutes `" + d.substitute + "`" : ""));
  }
  if (t.kind === "operation") {
    // The extends chain, one level at a time; each name once, so cycles end.
    const seen = new Set([t.name]);
    let level = [t.name];
    const chain = [];
    while (level.length && chain.length < 20) {
      const next = [];
      for (const n of level) for (const d of index.platformDefs("operation", n)) {
        if (d.extends && !seen.has(d.extends)) { seen.add(d.extends); next.push(d.extends); }
      }
      if (next.length) chain.push(next.map((n) => "`" + n + "`").join(" | "));
      level = next;
    }
    if (chain.length) lines.push("", "Extends: " + chain.join(" → "));
  }
  return lines.join("\n");
}

module.exports = { indexFile, usages, target, definitions, references, hover, isActionsFile };
