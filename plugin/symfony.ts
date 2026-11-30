// Symfony commands, on top of tabhan-php's (./main.ts). Ids use PREFIX (./id.mjs).
import { refreshFiles, requirePrograms } from "./main.ts";
import { commands, editor, process, settings, window, workspace } from "mayoi";
import { PREFIX } from "./id.mjs";
import { LAUNCHER, RESOLVER } from "./launch.mjs";
import { classItems, declarationLine } from "./classes.mjs";
import { bundleItems, templateItems } from "./lists.mjs";

type Route = { name: string; path: string; methods: string[]; controller: string; file: string; line: number };
type Place = { root: string; dir: string };

requirePrograms([{ name: "typescript-language-server", label: "typescript-language-server", setting: "javascriptPath",
  packages: ["typescript-language-server", "typescript@5"], what: "JavaScript" }]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function text(file: string): Promise<string | null> {
  try { return await workspace.readFile(file); } catch (e) { return null; }
}

// The storage folder, where the language servers write the index files the commands read
// (routes.json, classes.json): {root, dir}, or null after saying why there is none.
export async function storageDir(what: string): Promise<Place | null> {
  const root = await workspace.root();
  if (!root) return null;
  const storage = settings.get<string>("storagePath") || ".mayoi/" + PREFIX;
  if (storage.startsWith("/") && (await workspace.isRemote())) {
    await window.notify(what + " needs a storagePath relative to the project in SSH folders.");
    return null;
  }
  return { root, dir: storage.startsWith("/") ? storage : root + "/" + storage };
}

// Has the index built again from nothing, and waits for it. A command cannot send a
// language server a message, so it writes a token to the storage folder's "reindex" file:
// every running server answers in reindex.ack, rebuilds, writes the index files and then
// reindex.done. When none answers (no file of the servers' languages is open, so Mayoi
// started none), the server's script builds the index once on the folder's machine instead.
async function build(at: Place): Promise<void> {
  const token = String(Date.now());
  const is = async (name: string) => ((await text(at.dir + "/" + name)) || "").trim() === token;
  let answered = false;
  try {
    await workspace.writeFile(at.dir + "/reindex", token);
    for (let i = 0; i < 6 && !answered; i++) { await sleep(500); answered = await is("reindex.ack"); }
  } catch (e) { /* no storage folder yet: no server ever ran here */ }
  if (!answered) {
    const input = JSON.stringify({ settings: settings.all() });
    const r = await process.run("sh", ["-c", LAUNCHER, PREFIX, RESOLVER, "index"], { cwd: at.root, input, timeout: 60000 });
    if (r.code !== 0) throw new Error(r.stderr.trim() || "the index could not start");
    const launch = JSON.parse(r.stdout);
    const b = await process.run(launch.command, launch.args.concat(token), { cwd: at.root, timeout: 300000 });
    if (b.code !== 0) throw new Error(b.stderr.trim().split("\n").pop() || "the index build failed");
    return;
  }
  for (let i = 0; i < 240; i++) {
    if (await is("reindex.done")) return;
    await sleep(500);
  }
  throw new Error("the language servers did not finish the index within 120 s; see Plugins → Show Plugin Log");
}

// The parsed index files (by name) of the storage folder. When one is missing the index
// is built first, with a progress spinner. null (after a message) when that fails.
// A file is read again only when it changed: the larger ones are several MB.
const parsed = new Map<string, { mtime: number; size: number; data: unknown }>();
export async function indexFiles(at: Place, names: string[]): Promise<unknown[] | null> {
  const stats = () => Promise.all(names.map((n) => workspace.stat(at.dir + "/" + n).catch(() => null)));
  let st = await stats();
  if (st.some((x) => !x)) {
    try {
      await window.progress("Building the index…", () => build(at));
    } catch (e) {
      await window.fail("Building the index failed: " + String(e instanceof Error ? e.message : e));
      return null;
    }
    st = await stats();
  }
  try {
    return await Promise.all(names.map(async (n, i) => {
      const file = at.dir + "/" + n, x = st[i], c = parsed.get(file);
      if (!x) return [];
      if (c && c.mtime === x.mtime && c.size === x.size) return c.data;
      const data = JSON.parse(await workspace.readFile(file));
      parsed.set(file, { mtime: x.mtime, size: x.size, data });
      return data;
    }));
  } catch (e) {
    await window.fail("An index file could not be read; run Rebuild Index.");
    return null;
  }
}

// Rebuild Index: the language servers build their index again now, and Open File lists
// the folder's files again.
export async function rebuildIndex() {
  const at = await storageDir("Rebuild Index");
  if (!at) return;
  try {
    await window.progress("Rebuilding the index…", () => Promise.all([build(at), refreshFiles()]));
    await window.notify("Index rebuilt.");
  } catch (e) {
    await window.fail("Rebuild Index failed: " + String(e instanceof Error ? e.message : e));
  }
}
export const rebuildIndexCommand = commands.register(PREFIX + ".rebuildIndex", rebuildIndex);

// Go to Route: the routes the language servers indexed (routes.json in the storage folder).
// Exported for plugins built on this one, which may dispose of it when they replace it.
export const goToRouteCommand = commands.register(PREFIX + ".goToRoute", async () => {
  const at = await storageDir("Go to Route");
  const read = at && (await indexFiles(at, ["routes.json"]));
  if (!at || !read) return;
  const items = (read[0] as Route[]).map((r) => ({
    label: r.name,
    description: (r.methods.length ? r.methods.join("|") + " " : "") + r.path,
    detail: r.controller,
    route: r,
  }));
  const it = await window.pick(items, { placeholder: "Go to a route by name or path" });
  if (it) await workspace.open(it.route.file, { line: it.route.line + 1 });
});

// Go to Class: every class Composer's autoload reaches, project and vendor (classes.json in
// the storage folder), by its full name; opens the file at the declaration.
export async function goToClass() {
  const at = await storageDir("Go to Class");
  const read = at && (await indexFiles(at, ["classes.json"]));
  if (!at || !read) return;
  const it = await window.pick(classItems(read[0]), { placeholder: "Go to a PHP class by name or namespace" });
  if (!it) return;
  const src = await text(it.file.startsWith("/") ? it.file : at.root + "/" + it.file);
  await workspace.open(it.file, { line: src === null ? 1 : declarationLine(src, it.label) });
}
export const goToClassCommand = commands.register(PREFIX + ".goToClass", goToClass);

// Go to Template: every Twig template by the name Twig loads it by (templates.json in the
// storage folder). Go to Bundle: every bundle, opening its class (bundles.json).
// Both are exported for plugins built on this one, which may dispose of them.
async function pickFrom(what: string, name: string, items: (data: unknown) => { file: string }[], placeholder: string) {
  const at = await storageDir(what);
  const read = at && (await indexFiles(at, [name]));
  if (!at || !read) return;
  const it = await window.pick(items(read[0]), { placeholder });
  if (it) await workspace.open(it.file, { line: 1 });
}
export const goToTemplateCommand = commands.register(PREFIX + ".goToTemplate",
  () => pickFrom("Go to Template", "templates.json", templateItems, "Go to a Twig template by name"));
export const goToBundleCommand = commands.register(PREFIX + ".goToBundle",
  () => pickFrom("Go to Bundle", "bundles.json", bundleItems, "Go to a bundle by name"));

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
