// Oro commands, on top of the Symfony ones (./symfony.ts). Ids use PREFIX (./id.mjs).
import "./symfony.ts";
import { commands, settings, window, workspace } from "mayoi";
import { PREFIX } from "./id.mjs";

type OroSymbol = { type: string; name: string; file: string; line: number };

// Go to Oro Definition: the datagrids, operations, action groups, ACL resources, workflows and
// menus the language servers indexed (oro.json in the storage folder).
commands.register(PREFIX + ".goToOroSymbol", async () => {
  const root = await workspace.root();
  if (!root) return;
  const storage = settings.get<string>("storagePath") || ".mayoi/" + PREFIX;
  if (storage.startsWith("/") && (await workspace.isRemote())) {
    await window.notify("Go to Oro Definition needs a storagePath relative to the project in SSH folders.");
    return;
  }
  const file = (storage.startsWith("/") ? storage : root + "/" + storage) + "/oro.json";
  let symbols: OroSymbol[];
  try {
    symbols = JSON.parse(await workspace.readFile(file));
  } catch (e) {
    await window.notify("No Oro definitions yet: open a PHP, YAML or XML file of the project so that the index starts, then try again.");
    return;
  }
  const items = symbols.map((s) => ({ label: s.name, description: s.type, detail: s.file + ":" + (s.line + 1), symbol: s }));
  const it = await window.pick(items, { placeholder: "Go to a datagrid, operation, action group, ACL, workflow or menu by name" });
  if (it) await workspace.open(it.symbol.file, { line: it.symbol.line + 1 });
});
