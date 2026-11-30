// Pure helpers of Go to Oro Definition (no Mayoi API here, so that node --test can load them).
import { bundleItems, templateItems } from "./lists.mjs";

// Pick items from translations.json ([[file, locale, domain, [[key, line, value]]]]): the key is
// the label and the text is in the description, so both are searched; the detail is file:line,
// which placeOf reads back. Nothing else: the items go to the pick box as they are (pickLarge),
// and translations.items.json holds this very list, written by the language servers. pause (a
// function answering a promise) is awaited every few thousand keys: tens of thousands take a
// while in the plugin's interpreted JavaScript.
export async function translationItems(data, pause) {
  const out = [];
  let next = 5000;
  for (const [file, locale, domain, keys] of Array.isArray(data) ? data : []) {
    for (const [key, line, value] of keys) out.push({ label: key, description: "[" + locale + " " + domain + "] " + value, detail: file + ":" + (line + 1) });
    if (pause && out.length >= next) { next = out.length + 5000; await pause(); }
  }
  return out;
}

// {file, line (0-based)} of a "file:line" detail.
export function placeOf(detail) {
  const i = String(detail).lastIndexOf(":");
  return { file: detail.slice(0, i), line: Math.max(0, Number(detail.slice(i + 1)) - 1) };
}

// Pick items from oro.json ([{type, name, file, line}]), each with its type.
export function symbolItems(symbols) {
  return (Array.isArray(symbols) ? symbols : []).map((s) => ({
    type: s.type, label: s.name, description: s.type, detail: s.file + ":" + (s.line + 1), file: s.file, line: s.line,
  }));
}

// Pick items from routes.json.
export function routeItems(routes) {
  return (Array.isArray(routes) ? routes : []).map((r) => ({
    type: "route", label: r.name, description: "route " + (r.methods.length ? r.methods.join("|") + " " : "") + r.path,
    detail: r.controller || r.file + ":" + (r.line + 1), file: r.file, line: r.line,
  }));
}

const typed = (type, items) => items.map((it) => Object.assign(it, { type }));

// The index files of the storage folder behind the first box's types, and what makes their pick
// items. A type is read from its own file only, after it was chosen.
export const SOURCES = [
  { name: "oro.json", types: ["ACL", "JS module", "action group", "datagrid", "menu", "operation", "workflow"], make: symbolItems },
  { name: "routes.json", types: ["route"], make: routeItems },
  { name: "bundles.json", types: ["bundle"], make: (data) => typed("bundle", bundleItems(data)) },
  { name: "templates.json", types: ["template"], make: (data) => typed("template", templateItems(data)) },
];

// Pick items from oro.json, routes.json, bundles.json and templates.json, each with its type.
export function definitionItems(symbols, routes, bundles, templates) {
  return [].concat(...[symbols, routes, bundles, templates].map((data, i) => SOURCES[i].make(data)));
}

export const ALL = "All types", FILES = "File (incl. vendor)", CLASSES = "PHP class", TRANSLATIONS = "translation";

// The sources to read for a type of the first box: all of them for All types, else the one that
// holds it (oro.json for a type this list does not know).
export function sourcesFor(type) {
  if (type === ALL) return SOURCES;
  return [SOURCES.find((s) => s.types.includes(type)) || SOURCES[0]];
}

// How many items each type of a source has, 0 for a type of it without any: {type: count}.
export function countTypes(items, types) {
  const counts = {};
  for (const t of types || []) counts[t] = 0;
  for (const s of items) counts[s.type] = (counts[s.type] || 0) + 1;
  return counts;
}

// The choices of the first box: All types, the indexed types by name, then the lists read on
// demand (classes, translations: too many to mix into All types) and files. The last choice
// comes first. The box shows before any index file is read, so the counts are those of the last
// time each file was read (counts: {type: count}, kept by the command); a type never read shows
// none.
export function typeChoices(counts, last) {
  const known = counts && typeof counts === "object" ? counts : {};
  const note = { [CLASSES]: "every class, interface, trait and enum, vendor included", [TRANSLATIONS]: "keys and texts, every locale",
    [FILES]: "every file, vendor included" };
  const indexed = [...new Set([].concat(...SOURCES.map((s) => s.types), Object.keys(known)))].sort();
  const all = indexed.every((t) => typeof known[t] === "number") ? String(indexed.reduce((n, t) => n + known[t], 0)) : "";
  const types = [ALL, ...indexed, CLASSES, TRANSLATIONS, FILES];
  if (last && types.includes(last)) types.sort((a, b) => (a === last ? -1 : b === last ? 1 : 0));
  return types.map((t) => ({ label: t, description: note[t] || (t === ALL ? all : typeof known[t] === "number" ? String(known[t]) : ""), type: t }));
}
