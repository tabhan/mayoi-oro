// Oro menus (Resources/config/oro/navigation.yml, NavigationBundle): items (menu_config.items),
// their places in menus (menu_config.tree: menu name -> children -> item key -> children ...),
// titles, extras.routes, and the menu names of the Twig functions oro_menu_render / oro_menu_get.
//
// Platform kinds: "nav.menu" (a root key of tree), "nav.item" (an item key under items; with
// route, label and acl when given) and "nav.place" (an item key under some children of a tree).
// Usages in Twig come from the lazy scan as type "nav.menu".
// extras.routes entries follow RoutePatternVoter: a full route name, a regex that starts with "/"
// and ends with the only closing "/", or a string with "*" (each "*" becomes \w+, anchored).
"use strict";
const path = require("path");
const yaml = require("./yaml");

const posix = (f) => f.split(path.sep).join("/");
const NAV_FILE = /\/config\/oro\/navigation\.ya?ml$/;
const isNavFile = (f) => NAV_FILE.test(posix(f));
const NAME = /^[\w][\w.\-]*$/;
const TWIG_CALL = /\boro_menu_(?:render|get)\s*\(\s*(?:\[\s*)?(['"])([\w][\w.\-]*)\1/g;
const rel = (index, f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r; };
const startsWith = (anc, ...p) => p.every((k, i) => anc[i] === k);
const clean = (it) => { const q = /^['"]/.test(it.text) ? 1 : 0; return { text: yaml.unquote(it.text), col: it.col + q }; };

// The names a key line or list item gives: [{text, col}] (a scalar, or a flow list).
function values(l) {
  if (!l.value) return [];
  if (l.value.startsWith("[")) {
    const end = l.value.lastIndexOf("]");
    return yaml.flowItems(l.value.slice(1, end < 0 ? undefined : end), l.valueCol + 1).map(clean);
  }
  return [clean({ text: l.value, col: l.valueCol })];
}

// The extras.routes entries of line l: [{text, col}]. anc: ancestor keys.
function routeEntries(l, anc) {
  if (!startsWith(anc, "navigation", "menu_config")) return [];
  if (l.key === "routes" && !l.dash && anc[anc.length - 1] === "extras") return values(l);
  if (l.key === null && l.dash && anc[anc.length - 1] === "routes" && anc[anc.length - 2] === "extras") return values(l);
  return [];
}

// Does the entry say a route by its full name (and not a pattern)?
const isPattern = (s) => s.includes("*") || (s.startsWith("/") && s.length > 1 && s.lastIndexOf("/") === s.length - 1);

// The regular expression Oro tests route names with, or null for a full name or an invalid pattern.
function matcher(pattern) {
  try {
    if (pattern.startsWith("/") && pattern.length > 1 && pattern.lastIndexOf("/") === pattern.length - 1) return new RegExp(pattern.slice(1, -1));
    if (pattern.includes("*")) return new RegExp("^" + pattern.replace(/\*/g, "\\w+") + "$");
  } catch (e) { /* invalid */ }
  return null;
}

// Route names an extras.routes entry matches.
function matchingRoutes(index, pattern) {
  const re = matcher(pattern);
  const names = [...index.routes.keys()];
  return (re ? names.filter((n) => re.test(n)) : names.filter((n) => n === pattern)).sort();
}

// ---- reading one file ----
function indexFile(index, file, text) {
  if (!isNavFile(file) || !/^navigation\s*:/m.test(text)) return [];
  const ls = yaml.lines(text);
  const ancs = yaml.allAncestors(ls);
  const out = [];
  let item = null;
  ls.forEach((l, i) => {
    if (l.key === null || l.dash) return;
    const anc = ancs[i];
    if (!startsWith(anc, "navigation", "menu_config")) return;
    const at = { line: l.line, character: l.keyCol, length: l.keyLen };
    if (anc.length === 3 && anc[2] === "items") {
      item = Object.assign({ kind: "nav.item", name: l.key }, at);
      out.push(item);
    } else if (anc.length === 4 && anc[2] === "items" && item && l.value) {
      if (l.key === "route") item.route = yaml.unquote(l.value);
      else if (l.key === "label") item.label = yaml.unquote(l.value);
    } else if (anc.length === 3 && anc[2] === "tree") {
      out.push(Object.assign({ kind: "nav.menu", name: l.key }, at));
    } else if (anc.length >= 5 && anc.length % 2 === 1 && anc[2] === "tree" && anc[anc.length - 1] === "children") {
      out.push(Object.assign({ kind: "nav.place", name: l.key, menu: anc[3], parent: anc.length > 5 ? anc[anc.length - 2] : null }, at));
    }
  });
  return out;
}

// ---- cursor ----
const known = (index, kind, name) => index.platformDefs(kind, name).length > 0;
const onKey = (l, pos) => pos.character >= l.keyCol && pos.character <= l.keyCol + l.keyLen;
const inside = (p, pos) => pos.character >= p.col && pos.character <= p.col + p.text.length;

function yamlTarget(text, pos, file, index) {
  if (!isNavFile(file) || !/^navigation\s*:/m.test(text)) return null;
  const ls = yaml.lines(text);
  const idx = ls.findIndex((l) => l.line === pos.line);
  const l = ls[idx];
  if (!l) return null;
  const anc = yaml.allAncestors(ls)[idx];
  if (anc[0] !== "navigation") return null;
  if (l.key !== null && !l.dash && onKey(l, pos)) {
    if (anc.length === 2 && anc[1] === "titles") return index.route(l.key).length ? { kind: "route", id: l.key } : null;
    if (startsWith(anc, "navigation", "menu_config")) {
      if (anc.length === 3 && anc[2] === "items") return { kind: "nav.item", name: l.key, useReferences: true };
      if (anc.length === 3 && anc[2] === "tree") return { kind: "nav.menu", name: l.key };
      if (anc.length >= 5 && anc.length % 2 === 1 && anc[2] === "tree" && anc[anc.length - 1] === "children") return { kind: "nav.item", name: l.key };
    }
  }
  if (l.key === "route" && !l.dash && anc.length === 4 && anc[2] === "items" && l.value) {
    const id = yaml.unquote(l.value), c = clean({ text: l.value, col: l.valueCol });
    if (inside(c, pos) && index.route(id).length) return { kind: "route", id };
  }
  const e = routeEntries(l, anc).find((x) => inside(x, pos));
  if (e) {
    if (isPattern(e.text)) return { kind: "nav.pattern", pattern: e.text };
    return index.route(e.text).length ? { kind: "route", id: e.text } : null;
  }
  return null;
}

function twigRefs(text) {
  const out = [];
  if (text.indexOf("oro_menu_") < 0) return out;
  const src = text.split("\n");
  for (let line = 0; line < src.length; line++) {
    if (src[line].indexOf("oro_menu_") < 0) continue;
    TWIG_CALL.lastIndex = 0;
    let m;
    while ((m = TWIG_CALL.exec(src[line]))) out.push({ name: m[2], line, character: m.index + m[0].lastIndexOf(m[2]), length: m[2].length });
  }
  return out;
}

// Menu names inside the Twig functions: always a menu, whatever else the string names.
function target(lang, text, pos, file, index) {
  if (lang === "yaml") return yamlTarget(text, pos, file, index);
  if (lang !== "twig") return null;
  const u = twigRefs(text).find((x) => x.line === pos.line && pos.character >= x.character && pos.character <= x.character + x.length);
  return u && known(index, "nav.menu", u.name) ? { kind: "nav.menu", name: u.name } : null;
}

// ---- usages (Twig) ----
function usages(index, text, file) {
  if (!/\.twig$/.test(file) || !index._platform || !index._platform.has("nav.menu")) return [];
  return twigRefs(text).filter((u) => known(index, "nav.menu", u.name)).map((u) => ({ type: "nav.menu", id: u.name, line: u.line, character: u.character, length: u.length }));
}

// ---- lookups ----
const isMenu = (t) => t && t.kind === "nav.menu";
const isItem = (t) => t && t.kind === "nav.item";
const isPat = (t) => t && t.kind === "nav.pattern";

function definitions(index, t) {
  if (isMenu(t)) return index.platformDefs("nav.menu", t.name);
  if (isItem(t)) return index.platformDefs("nav.item", t.name);
  return isPat(t) ? [] : null;
}

const uniq = (list) => {
  const seen = new Set();
  return list.filter((p) => { const k = p.file + ":" + p.line + ":" + p.character; return !seen.has(k) && seen.add(k); });
};

async function references(index, t) {
  if (isItem(t)) return uniq(index.platformDefs("nav.item", t.name).concat(index.platformDefs("nav.place", t.name)));
  if (!isMenu(t)) return isPat(t) ? [] : null;
  const u = await index.usages();
  return uniq(index.platformDefs("nav.menu", t.name).concat(u.list.filter((x) => x.type === "nav.menu" && x.id === t.name)));
}

const at = (index, d) => "`" + rel(index, d.file) + ":" + (d.line + 1) + "`";

function hover(index, t) {
  if (isPat(t)) {
    const re = matcher(t.pattern);
    if (!re && isPattern(t.pattern)) return "**route pattern** `" + t.pattern + "` (not a valid pattern)";
    const names = matchingRoutes(index, t.pattern);
    const lines = ["**route pattern** `" + t.pattern + "`: " + names.length + " matching route" + (names.length === 1 ? "" : "s")];
    for (const n of names.slice(0, 10)) lines.push("- `" + n + "`");
    if (names.length > 10) lines.push("- ... " + (names.length - 10) + " more");
    return lines.join("\n");
  }
  if (isMenu(t)) {
    const defs = index.platformDefs("nav.menu", t.name);
    if (!defs.length) return null;
    const lines = ["**menu** `" + t.name + "`"];
    for (const d of defs) lines.push("- tree " + at(index, d));
    return lines.join("\n");
  }
  if (!isItem(t)) return null;
  const defs = index.platformDefs("nav.item", t.name);
  if (!defs.length) return null;
  const lines = ["**menu item** `" + t.name + "`"];
  for (const d of defs) {
    const bits = [];
    if (d.route) bits.push("route `" + d.route + "`");
    if (d.label) bits.push("label `" + d.label + "`");
    lines.push("- " + at(index, d) + (bits.length ? " (" + bits.join(", ") + ")" : ""));
  }
  const places = index.platformDefs("nav.place", t.name);
  if (places.length) {
    lines.push("", "Placed in:");
    for (const p of places) lines.push("- menu `" + p.menu + "`" + (p.parent ? " under `" + p.parent + "`" : "") + " in " + at(index, p));
  }
  return lines.join("\n");
}

module.exports = { indexFile, target, usages, definitions, references, hover, isNavFile, matcher, matchingRoutes };
