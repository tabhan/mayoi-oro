// Oro commands, on top of the Symfony ones (./symfony.ts). Ids use PREFIX (./id.mjs).
import { openFile, openFileCommand, refreshFilesCommand } from "./main.ts";
import { goToRouteCommand } from "./symfony.ts";
import { commands, settings, storage, window, workspace } from "mayoi";
import { PREFIX } from "./id.mjs";

type OroSymbol = { type: string; name: string; file: string; line: number };

// Go to Oro Definition replaces the separate searches: Open File (incl. vendor) and Go to Route are
// choices of its first box, and the file list refreshes itself, so those commands go.
for (const c of [openFileCommand, refreshFilesCommand, goToRouteCommand]) c.dispose();

type Route = { name: string; path: string; methods: string[]; controller: string; file: string; line: number };

// Go to Oro Definition: one entry point for everything the plugin can search. A first box picks
// what to search (the last choice comes first, so Enter repeats it):
// - All types, or one of the Oro definitions the language servers indexed (oro.json in the
//   storage folder: datagrids, operations, action groups, ACL resources, workflows, menus, JS
//   modules) or the routes (routes.json);
// - File (incl. vendor), which runs Open File (incl. vendor).
// A second box lists the definitions of that type.
commands.register(PREFIX + ".goToOroSymbol", async () => {
  const root = await workspace.root();
  if (!root) return;
  const storageDir = settings.get<string>("storagePath") || ".mayoi/" + PREFIX;
  if (storageDir.startsWith("/") && (await workspace.isRemote())) {
    await window.notify("Go to Oro Definition needs a storagePath relative to the project in SSH folders.");
    return;
  }
  const dir = storageDir.startsWith("/") ? storageDir : root + "/" + storageDir;
  const read = async <T>(name: string): Promise<T[]> => {
    try { return JSON.parse(await workspace.readFile(dir + "/" + name)); } catch (e) { return []; }
  };
  const symbols = (await read<OroSymbol>("oro.json")).map((s) => ({
    type: s.type, label: s.name, description: s.type, detail: s.file + ":" + (s.line + 1), file: s.file, line: s.line,
  }));
  const routes = (await read<Route>("routes.json")).map((r) => ({
    type: "route", label: r.name, description: "route " + (r.methods.length ? r.methods.join("|") + " " : "") + r.path,
    detail: r.controller || r.file + ":" + (r.line + 1), file: r.file, line: r.line,
  }));
  const all = symbols.concat(routes);

  const ALL = "All types", FILES = "File (incl. vendor)";
  const counts = new Map<string, number>();
  for (const s of all) counts.set(s.type, (counts.get(s.type) || 0) + 1);
  const types = [ALL, ...[...counts.keys()].sort(), FILES];
  const last = storage.get<string>("oroSymbolType", { folder: true });
  if (last && types.includes(last)) types.sort((a, b) => (a === last ? -1 : b === last ? 1 : 0));
  const kind = await window.pick(types.map((t) => ({
    label: t,
    description: t === FILES ? "every file, vendor included" : String(t === ALL ? all.length : counts.get(t)),
    type: t,
  })), { placeholder: "Search what? (Enter repeats the last choice)" });
  if (!kind) return;
  storage.set("oroSymbolType", kind.type, { folder: true });
  if (kind.type === FILES) { await openFile(); return; }
  if (!all.length) {
    await window.notify("Nothing indexed yet: open a PHP, YAML or XML file of the project so that the index starts, then try again.");
    return;
  }
  const items = kind.type === ALL ? all : all.filter((s) => s.type === kind.type);
  const it = await window.pick(items, { placeholder: kind.type === ALL ? "Go to a definition or route by name" : "Go to a " + kind.type + " by name" });
  if (it) await workspace.open(it.file, { line: it.line + 1 });
});
