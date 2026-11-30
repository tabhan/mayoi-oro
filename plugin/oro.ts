// Oro commands, on top of the Symfony ones (./symfony.ts). Ids use PREFIX (./id.mjs).
import "./symfony.ts";
import { commands, settings, storage, window, workspace } from "mayoi";
import { PREFIX } from "./id.mjs";

type OroSymbol = { type: string; name: string; file: string; line: number };

// Go to Oro Definition: the datagrids, operations, action groups, ACL resources, workflows, menus
// and JS modules the language servers indexed (oro.json in the storage folder). A first box
// picks the type (or all of them; the last choice comes first), a second one the definition.
commands.register(PREFIX + ".goToOroSymbol", async () => {
  const root = await workspace.root();
  if (!root) return;
  const storageDir = settings.get<string>("storagePath") || ".mayoi/" + PREFIX;
  if (storageDir.startsWith("/") && (await workspace.isRemote())) {
    await window.notify("Go to Oro Definition needs a storagePath relative to the project in SSH folders.");
    return;
  }
  const file = (storageDir.startsWith("/") ? storageDir : root + "/" + storageDir) + "/oro.json";
  let symbols: OroSymbol[];
  try {
    symbols = JSON.parse(await workspace.readFile(file));
  } catch (e) {
    await window.notify("No Oro definitions yet: open a PHP, YAML or XML file of the project so that the index starts, then try again.");
    return;
  }
  const ALL = "All types";
  const counts = new Map<string, number>();
  for (const s of symbols) counts.set(s.type, (counts.get(s.type) || 0) + 1);
  const last = storage.get<string>("oroSymbolType", { folder: true });
  const types = [ALL, ...[...counts.keys()].sort()];
  if (last && types.includes(last)) types.sort((a, b) => (a === last ? -1 : b === last ? 1 : 0));
  const kind = await window.pick(
    types.map((t) => ({ label: t, description: String(t === ALL ? symbols.length : counts.get(t)), type: t })),
    { placeholder: "Go to Oro Definition: which type?" });
  if (!kind) return;
  storage.set("oroSymbolType", kind.type, { folder: true });
  const shown = kind.type === ALL ? symbols : symbols.filter((s) => s.type === kind.type);
  const items = shown.map((s) => ({ label: s.name, description: s.type, detail: s.file + ":" + (s.line + 1), symbol: s }));
  const it = await window.pick(items, { placeholder: kind.type === ALL ? "Go to an Oro definition by name" : "Go to a " + kind.type + " by name" });
  if (it) await workspace.open(it.symbol.file, { line: it.symbol.line + 1 });
});
