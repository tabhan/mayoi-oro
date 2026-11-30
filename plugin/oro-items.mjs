// Pure helpers of Go to Oro Definition (no Mayoi API here, so that node --test can load them).
import { bundleItems, templateItems } from "./lists.mjs";

// Pick items from translations.json ([[file, locale, domain, [[key, line, value]]]]): the key is
// the label and the text is in the description, so both are searched.
export function translationItems(data) {
  const out = [];
  for (const [file, locale, domain, keys] of Array.isArray(data) ? data : []) {
    for (const [key, line, value] of keys) {
      out.push({ label: key, description: "[" + locale + " " + domain + "] " + value, detail: file + ":" + (line + 1), file, line });
    }
  }
  return out;
}

// Pick items from oro.json, routes.json, bundles.json and templates.json, each with its type.
export function definitionItems(symbols, routes, bundles, templates) {
  const out = (Array.isArray(symbols) ? symbols : []).map((s) => ({
    type: s.type, label: s.name, description: s.type, detail: s.file + ":" + (s.line + 1), file: s.file, line: s.line,
  }));
  for (const r of Array.isArray(routes) ? routes : []) {
    out.push({ type: "route", label: r.name, description: "route " + (r.methods.length ? r.methods.join("|") + " " : "") + r.path,
      detail: r.controller || r.file + ":" + (r.line + 1), file: r.file, line: r.line });
  }
  for (const it of bundleItems(bundles)) out.push(Object.assign(it, { type: "bundle" }));
  for (const it of templateItems(templates)) out.push(Object.assign(it, { type: "template" }));
  return out;
}

export const ALL = "All types", FILES = "File (incl. vendor)", CLASSES = "PHP class", TRANSLATIONS = "translation";

// The choices of the first box: All types, the indexed types by name, then the lists read on
// demand (classes, translations: too many to mix into All types) and files. The last choice
// comes first.
export function typeChoices(items, last) {
  const counts = new Map();
  for (const s of items) counts.set(s.type, (counts.get(s.type) || 0) + 1);
  const note = { [CLASSES]: "every class, interface, trait and enum, vendor included", [TRANSLATIONS]: "keys and texts, every locale",
    [FILES]: "every file, vendor included" };
  const types = [ALL, ...[...counts.keys()].sort(), CLASSES, TRANSLATIONS, FILES];
  if (last && types.includes(last)) types.sort((a, b) => (a === last ? -1 : b === last ? 1 : 0));
  return types.map((t) => ({ label: t, description: note[t] || String(t === ALL ? items.length : counts.get(t)), type: t }));
}
