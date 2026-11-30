// Symfony commands, on top of tabhan-php's (./main.ts). Ids use PREFIX (./id.mjs).
import "./main.ts";
import { commands, editor, settings, window, workspace } from "mayoi";
import { PREFIX } from "./id.mjs";

type Route = { name: string; path: string; methods: string[]; controller: string; file: string; line: number };

// Go to Route: the routes the language servers indexed (routes.json in the storage folder).
// Exported for plugins built on this one, which may dispose of it when they replace it.
export const goToRouteCommand = commands.register(PREFIX + ".goToRoute", async () => {
  const root = await workspace.root();
  if (!root) return;
  const storage = settings.get<string>("storagePath") || ".mayoi/" + PREFIX;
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

// Toggle Twig Comment: Mayoi's Toggle Line Comment knows no Twig comment, so
// this wraps the selected lines in {# #}, or unwraps them.
commands.register(PREFIX + ".toggleTwigComment", async () => {
  const ed = await editor.active();
  if (!ed) return;
  const doc = ed.document;
  const s = ed.selection;
  let first = Math.min(s.anchor.line, s.active.line), last = Math.max(s.anchor.line, s.active.line);
  if (last > first && (s.anchor.line > s.active.line ? s.anchor : s.active).character === 0) last--;
  const lines: string[] = [];
  for (let i = first; i <= last; i++) lines.push(await doc.lineAt(i));
  const text = lines.join("\n");
  // One comment around the whole selection: unwrap it. Twig comments do not
  // nest, so lines that hold one already cannot be wrapped.
  const m = /^(\s*)\{#\s?((?:(?!#\})[\s\S])*?)\s?#\}(\s*)$/.exec(text);
  let next: string;
  if (m) next = m[1] + m[2] + m[3];
  else if (/\{#|#\}/.test(text)) {
    await window.notify("These lines hold a Twig comment already, and Twig comments do not nest.");
    return;
  } else {
    const indent = /^\s*/.exec(text)![0];
    next = indent + "{# " + text.slice(indent.length) + " #}";
  }
  const end = { line: last, character: lines[lines.length - 1].length };
  await ed.edit([{ range: { start: { line: first, character: 0 }, end }, text: next }], { version: doc.version });
});
