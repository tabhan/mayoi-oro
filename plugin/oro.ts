// Oro commands, on top of the Symfony ones (./symfony.ts). Ids use PREFIX (./id.mjs).
import { openFile, openFileCommand, refreshFilesCommand } from "./main.ts";
import { goToBundleCommand, goToClass, goToClassCommand, goToRouteCommand, goToTemplateCommand, indexFiles, largeItems, serverLanguages, storageDir } from "./symfony.ts";
import { takes } from "./symfony.ts";
import { HANDED, handOff } from "./handoff.mjs";
import { commands, storage, window, workspace } from "mayoi";
import { PREFIX } from "./id.mjs";
import { ALL, CLASSES, FILES, TRANSLATIONS, countTypes, placeOf, sourcesFor, translationItems, typeChoices } from "./oro-items.mjs";
import { pickLarge, timer } from "./pick.mjs";

type Item = { label: string; description?: string; detail?: string; file: string; line: number; type?: string };

// Go to Oro Definition replaces the separate searches: Open File (incl. vendor), Go to Route,
// Go to Class, Go to Template and Go to Bundle are choices of its first box, and the file list
// refreshes itself (Rebuild Index does it too), so those commands go.
for (const c of [openFileCommand, refreshFilesCommand, goToRouteCommand, goToClassCommand, goToTemplateCommand, goToBundleCommand]) c.dispose();

// This plugin has a language server for HTML templates too.
serverLanguages.push("html");

// The counts the first box shows: {type: count}, as each index file was last read, kept per folder.
const COUNTS = "oroSymbolCounts", TYPE = "oroSymbolType";
const counted = new Map<string, unknown>(); // index file -> the items last counted
function count(name: string, types: string[], items: Item[]) {
  if (counted.get(name) === items) return;
  counted.set(name, items);
  const old = storage.get<Record<string, number>>(COUNTS, { folder: true }) || {};
  const now = Object.assign({}, old, countTypes(items, types));
  if (JSON.stringify(now) !== JSON.stringify(old)) storage.set(COUNTS, now, { folder: true });
}

// Go to Oro Definition: one entry point for everything the plugin can search. A first box picks
// what to search (the last choice comes first, so Enter repeats it). It shows at once: nothing
// is read before the choice, and then only the index file of that type (in the storage folder):
// - All types, or one of the Oro definitions the language servers indexed (oro.json: datagrids,
//   operations, action groups, ACL resources, workflows, menus, JS modules), the routes
//   (routes.json), the bundles (bundles.json: a bundle opens its class) or the Twig templates by
//   the name Twig loads them by (templates.json);
// - PHP class (classes.json) and translation (translations.json): large lists, not part of All
//   types, read as the pick items the servers write (classes.items.json, translations.items.json);
// - File (incl. vendor), which runs Open File (incl. vendor).
// A second box lists the definitions of that type. An index file that is missing is built first
// (indexFiles), whether or not a language server runs.
commands.register(PREFIX + ".goToOroSymbol", async (arg?: string) => {
  // The key is the JavaScript plugin's search too: a folder that is not this plugin's gets that one.
  const root = await workspace.root();
  const mine = !!root && (await takes(root));
  if (arg === HANDED) {
    if (!mine) return false;
  } else if (root && !mine) {
    if (!(await handOff(commands, PREFIX, ["tabhan-typescript.goToDefinition"]))) await storageDir("Go to Oro Definition"); // says why
    return true;
  }
  await search();
  return true;
});
async function search() {
  const last = storage.get<string>(TYPE, { folder: true });
  const kind = await window.pick(typeChoices(storage.get(COUNTS, { folder: true }), last),
    { placeholder: "Search what? (Enter repeats the last choice)" });
  if (!kind) return;
  if (kind.type !== last) storage.set(TYPE, kind.type, { folder: true });
  if (kind.type === FILES) { await openFile(); return; }
  if (kind.type === CLASSES) { await goToClass(); return; }
  const at = await storageDir("Go to Oro Definition");
  if (!at) return;
  const none = () => window.notify("Nothing of that type is indexed. Rebuild Index reads the project again.");
  const t = timer();
  if (kind.type === TRANSLATIONS) {
    const items = await largeItems(at, "translations.json", "translations.items.json", translationItems);
    if (!items) return;
    if (!items.length) { await none(); return; }
    t.lap("list");
    const picked = pickLarge(window, items, { placeholder: "Go to a translation by key or text" });
    t.lap("hand-off");
    console.log("Go to Oro Definition: " + items.length + " translations; " + t.text());
    const it = await picked;
    if (it && it.detail) { const p = placeOf(it.detail); await workspace.open(at.app + p.file, { line: p.line + 1 }); }
    return;
  }
  const sources = sourcesFor(kind.type);
  const read = await indexFiles(at, sources.map((s: any) => ({ name: s.name, as: "definitions", make: s.make })));
  if (!read) return;
  sources.forEach((s: any, i: number) => count(s.name, s.types, read[i]));
  let items: Item[] = read.length === 1 ? read[0] : ([] as Item[]).concat(...read);
  if (kind.type !== ALL) items = items.filter((s) => s.type === kind.type);
  if (!items.length) { await none(); return; }
  t.lap("list");
  const picked = window.pick(items, { placeholder: kind.type === ALL ? "Go to a definition, route, bundle or template by name" : "Go to a " + kind.type + " by name" });
  t.lap("hand-off");
  console.log("Go to Oro Definition: " + items.length + " of " + kind.type + "; " + t.text());
  const it = await picked;
  if (it) await workspace.open(at.app + it.file, { line: it.line + 1 });
}
