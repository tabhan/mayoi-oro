// tabhan-symfony's commands, on top of tabhan-php's (./main.ts).
import "./main.ts";
import { commands, settings, window, workspace } from "mayoi";

type Route = { name: string; path: string; methods: string[]; controller: string; file: string; line: number };

// Go to Route: the routes the language servers indexed (routes.json in the storage folder).
commands.register("tabhan-symfony.goToRoute", async () => {
  const root = await workspace.root();
  if (!root) return;
  const storage = settings.get<string>("storagePath") || ".mayoi/tabhan-symfony";
  if (storage.startsWith("/") && (await workspace.isRemote())) {
    await window.notify("Go to Route needs a storagePath relative to the project in SSH folders.");
    return;
  }
  const file = (storage.startsWith("/") ? storage : root + "/" + storage) + "/routes.json";
  let routes: Route[];
  try {
    routes = JSON.parse(await workspace.readFile(file));
  } catch (e) {
    await window.notify("No routes yet: open a PHP, YAML or XML file of the project so that the index starts, then try again.");
    return;
  }
  const items = routes.map((r) => ({
    label: r.name,
    description: (r.methods.length ? r.methods.join("|") + " " : "") + r.path,
    detail: r.controller,
    route: r,
  }));
  const it = await window.pick(items, { placeholder: "Go to a route by name or path" });
  if (it) await workspace.open(it.route.file, { line: it.route.line + 1 });
});
