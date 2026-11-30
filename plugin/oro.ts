// Oro commands, on top of the Symfony ones (./symfony.ts). Ids use PREFIX (./id.mjs).
import { openFile, openFileCommand, refreshFilesCommand } from "./main.ts";
import { goToBundleCommand, goToClass, goToClassCommand, goToRouteCommand, goToTemplateCommand, indexFiles, storageDir } from "./symfony.ts";
import { commands, storage, window, workspace } from "mayoi";
import { PREFIX } from "./id.mjs";
import { ALL, CLASSES, FILES, TRANSLATIONS, definitionItems, translationItems, typeChoices } from "./oro-items.mjs";

type Item = { label: string; description?: string; detail?: string; file: string; line: number; type?: string };

// Go to Oro Definition replaces the separate searches: Open File (incl. vendor), Go to Route,
// Go to Class, Go to Template and Go to Bundle are choices of its first box, and the file list
// refreshes itself (Rebuild Index does it too), so those commands go.
for (const c of [openFileCommand, refreshFilesCommand, goToRouteCommand, goToClassCommand, goToTemplateCommand, goToBundleCommand]) c.dispose();

// Go to Oro Definition: one entry point for everything the plugin can search. A first box picks
// what to search (the last choice comes first, so Enter repeats it):
// - All types, or one of the Oro definitions the language servers indexed (oro.json in the
//   storage folder: datagrids, operations, action groups, ACL resources, workflows, menus, JS
//   modules), the routes (routes.json), the bundles (bundles.json: a bundle opens its class) or
//   the Twig templates by the name Twig loads them by (templates.json);
// - PHP class (classes.json) and translation (translations.json): large lists, read only when
//   chosen and not part of All types;
// - File (incl. vendor), which runs Open File (incl. vendor).
// A second box lists the definitions of that type. An index file that is missing is built first
// (indexFiles), whether or not a language server runs.
commands.register(PREFIX + ".goToOroSymbol", async () => {
  const at = await storageDir("Go to Oro Definition");
  if (!at) return;
  const read = await indexFiles(at, ["oro.json", "routes.json", "bundles.json", "templates.json"]);
  if (!read) return;
  const all = definitionItems(read[0], read[1], read[2], read[3]);
  const kind = await window.pick(typeChoices(all, storage.get<string>("oroSymbolType", { folder: true })),
    { placeholder: "Search what? (Enter repeats the last choice)" });
  if (!kind) return;
  storage.set("oroSymbolType", kind.type, { folder: true });
  if (kind.type === FILES) { await openFile(); return; }
  if (kind.type === CLASSES) { await goToClass(); return; }
  let items: Item[] = kind.type === ALL ? all : all.filter((s: Item) => s.type === kind.type);
  if (kind.type === TRANSLATIONS) {
    const t = await indexFiles(at, ["translations.json"]);
    if (!t) return;
    items = translationItems(t[0]);
  }
  if (!items.length) {
    await window.notify("Nothing of that type is indexed. Rebuild Index reads the project again.");
    return;
  }
  const it = await window.pick(items, { placeholder: kind.type === ALL ? "Go to a definition, route, bundle or template by name"
    : kind.type === TRANSLATIONS ? "Go to a translation by key or text" : "Go to a " + kind.type + " by name" });
  if (it) await workspace.open(it.file, { line: it.line + 1 });
});
