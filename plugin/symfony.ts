// Symfony commands, on top of tabhan-php's (./main.ts). Ids use PREFIX (./id.mjs).
import { HANDED, handOff } from "./handoff.mjs";
import { activeMode, off, refused, onlyIn, openedLanguages, refreshFiles, runner } from "./main.ts";
import { commands, editor, events, process, settings, window, workspace } from "mayoi";
import { PREFIX } from "./id.mjs";
import { RESOLVER, resolverArgs } from "./launch.mjs";
import { classItems, declarationLine } from "./classes.mjs";
import { bundleItems, routeItems, templateItems } from "./lists.mjs";
import { pickLarge, timer } from "./pick.mjs";
import { fileCache, hostOf, isMissing, parseDone, reaches, serversLikely } from "./reindex.mjs";

// app: the application's folder below the opened one, with a slash ("" for that folder): the index's paths are in it.
type Place = { root: string; dir: string; app: string };
type Stat = { mtime: number; size: number };
type Item = { label: string; description?: string; detail?: string };
type Located = { label: string; description?: string; detail?: string; file: string; line: number };
type Done = { token: string; ok: boolean; message: string };

// The languages the plugin's language servers serve. Exported for plugins built on this one,
// which add theirs.
export const serverLanguages = ["php", "yaml", "xml", "twig"];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const message = (e: unknown) => String(e instanceof Error ? e.message : e);

// Whether root is a Symfony project, as the servers' resolver tells on the folder's machine; null when it
// could not be asked (no node, a lost connection). The answer is kept; again asks once more.
// app is the application's folder below root ("" for root itself).
type Found = { project: boolean; app: string };
const projects = new Map<string, Promise<Found | null>>();
export async function symfonyProject(root: string, again = false): Promise<boolean | null> {
  const found = await detect(root, again);
  return found && found.project;
}
function detect(root: string, again = false): Promise<Found | null> {
  let p = again ? undefined : projects.get(root);
  if (!p) {
    p = runner.parts(resolverArgs("detect"), RESOLVER, ["detect"], { cwd: root, timeout: 60000 }, "{}")
      .then((r: { code: number; stdout: string }) => (r.code === 0 ? (JSON.parse(r.stdout) as Found) : null))
      .catch(() => null)
      .then((answer: Found | null) => {
        if (answer === null) projects.delete(root);
        return answer;
      });
    projects.set(root, p!);
  }
  return p!;
}
// Outside a Symfony project the plugin does nothing unasked: nothing noted, looked for or listed.
onlyIn(async (root: string) => (await symfonyProject(root)) === true, "a Symfony project: a composer.json that requires Symfony");

// Whether the folder is this plugin's, for a command whose key other plugins bind too (handoff.mjs); a machine
// that could not be asked counts as yes, and the command then says what is wrong.
export async function takes(root: string) {
  const mode = await activeMode(root);
  return mode === "automatic" ? (await symfonyProject(root)) !== false : mode === "on";
}
// composer.json saved: the folder may have become a Symfony project, or stopped being one.
events.on("editor.didSave", async (e) => {
  if (e.path && e.path.endsWith("/composer.json")) projects.clear();
});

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
  if (await off(root, what)) return null;
  // A folder that was none when last asked may have become one.
  if ((await activeMode(root)) === "automatic" && (await reachable({ root, dir: "", app: "" })) && (await symfonyProject(root)) === false && (await symfonyProject(root, true)) === false) {
    await window.notify(what + " needs a Symfony project: a composer.json that requires Symfony.");
    return null;
  }
  const found = (await reachable({ root, dir: "", app: "" })) ? await detect(root) : null;
  const app = found && found.app ? found.app + "/" : "";
  const base = app ? root + "/" + found!.app : root;
  return { root: base, app, dir: storage.startsWith("/") ? storage : base + "/" + storage };
}

// ---- The folder's machine ----
// workspace.stat answers null for a missing file and for a call that failed alike, so a dropped
// SSH connection looks like a missing index. The folder itself is never missing: when it does
// not answer either, the connection is gone.
async function reachable(at: Place) {
  try { return !!(await workspace.stat(at.root)); } catch (e) { return false; }
}
const LOST = "Lost the connection to ";
function lost(at: Place) {
  return new Error(LOST + (hostOf(at.root) || "the folder's machine") + ". Reconnect and run the command again.");
}
// What to say when reading or building the index failed with e.
const failure = (what: string, e: unknown) => (message(e).startsWith(LOST) ? message(e) : what + message(e));

// A file's text; null when it is missing. Throws when the read failed for another reason.
async function read(file: string): Promise<string | null> {
  try { return await workspace.readFile(file); } catch (e) { if (isMissing(e)) return null; throw e; }
}

// The stats of files of the storage folder, null for a missing one. Throws when the machine
// does not answer.
async function stats(at: Place, names: string[]): Promise<(Stat | null)[]> {
  const st = await Promise.all(names.map((n) => workspace.stat(at.dir + "/" + n).catch(() => null)));
  if (st.some((x: Stat | null) => !x) && !(await reachable(at))) throw lost(at);
  return st;
}

// Reads a file of the storage folder every 500 ms until ready(its text) answers a value, for ms
// at most (then undefined). Three reads in a row that fail with the machine not answering end it.
async function poll(at: Place, name: string, ms: number, ready: (text: string | null) => unknown): Promise<unknown> {
  let errors = 0;
  for (const end = Date.now() + ms; Date.now() < end;) {
    let text: string | null = null;
    try {
      text = await read(at.dir + "/" + name);
      errors = 0;
    } catch (e) {
      if (await reachable(at)) errors = 0;
      else if (++errors >= 3) throw lost(at);
    }
    const v = ready(text);
    if (v !== undefined) return v;
    await sleep(500);
  }
  return undefined;
}

// ---- Building the index ----
// Has the index built again from nothing, and waits for it. A command cannot send a language
// server a message, so it writes a token to the storage folder's "reindex" file: every running
// server answers in reindex.ack, rebuilds, writes the index files and then reindex.done
// ("<token> ok" or "<token> fail <message>"). Mayoi starts a server when a file of its language
// opens: when none was opened in this folder, or none answers within 10 s, the server's script
// builds the index once on the folder's machine instead.
// One build runs per storage folder at a time: callers during it share it, so no caller's token
// is overwritten by another's.
const builds = new Map<string, Promise<void>>();
export function build(at: Place): Promise<void> {
  let b = builds.get(at.dir);
  if (!b) {
    b = run(at);
    builds.set(at.dir, b);
    b.then(() => {}, () => {}).then(() => builds.delete(at.dir));
  }
  return b;
}

async function run(at: Place): Promise<void> {
  const token = String(Date.now());
  const t = timer();
  let servers = serversLikely(openedLanguages(at.root), serverLanguages), answered = false;
  try {
    await workspace.writeFile(at.dir + "/reindex", token);
  } catch (e) {
    if (!(await reachable(at))) throw lost(at);
    servers = false; // no storage folder yet: no server ever ran here
  }
  if (servers) {
    answered = !!(await window.progress("Waiting for the language servers…",
      () => poll(at, "reindex.ack", 10000, (text) => (reaches(text, token) ? true : undefined))));
    t.lap("ack");
  }
  if (!answered) {
    await window.progress("Indexing the project…", async () => {
      const input = JSON.stringify({ settings: settings.all() });
      // The resolver has more than 100,000 characters: where there is no sh (Windows) it goes in on stdin.
      const r = await runner.parts(resolverArgs("index"), RESOLVER, ["index"], { cwd: at.root, timeout: 60000 }, input);
      if (r.code !== 0) throw new Error(r.stderr.trim() || "the index could not start");
      const launch = JSON.parse(r.stdout);
      // process.run takes no environment: env sets the launch's (the plugin's name for the log).
      const b = await runner.env(launch.env || {}, launch.command, launch.args.concat(token), { cwd: at.root, timeout: 300000 });
      if (b.code !== 0) throw new Error(b.stderr.trim().split("\n").pop() || "the index build failed");
    });
    t.lap("build without a server");
    console.log("index: " + t.text());
    return;
  }
  const done = (await window.progress("Indexing the project…", () => poll(at, "reindex.done", 120000, (text) => {
    const d = parseDone(text);
    return d && reaches(d.token, token) ? d : undefined;
  }))) as Done;
  t.lap("build by the servers");
  console.log("index: " + t.text());
  if (!done) throw new Error("the language servers did not finish the index within 120 s; see Plugins → Show Plugin Log");
  if (!done.ok) throw new Error((done.message || "the language servers could not build the index") + "; see Plugins → Show Plugin Log");
}

// ---- Reading the index files ----
// What a command makes from an index file is kept while the file has the same mtime and size:
// the file is not read again, and its items are not made again. The larger lists are dropped
// first when they pass 40 MB of files in all.
const made = fileCache(40 << 20);

// The stats of index files, after building the index when one is missing (with progress in the
// status bar). null after a message when that fails.
export async function ensure(at: Place, names: string[], optional: string[]): Promise<(Stat | null)[] | null> {
  try {
    let st = await stats(at, names.concat(optional));
    if (st.slice(0, names.length).some((x) => !x)) {
      await build(at);
      st = await stats(at, names.concat(optional));
    }
    return st;
  } catch (e) {
    await window.fail(failure("Building the index failed: ", e));
    return null;
  }
}

// What make gives for the parsed file name of the storage folder (st: its stat), kept under
// name and as. make may answer a promise.
async function load(at: Place, name: string, st: Stat | null, as: string, make: (data: unknown) => unknown): Promise<any> {
  const file = at.dir + "/" + name, key = file + "\n" + as;
  const kept = made.get(key, st);
  if (kept !== undefined) return kept;
  const t = timer();
  const text = await workspace.readFile(file);
  t.lap("read");
  const data = JSON.parse(text);
  t.lap("parse");
  const value = await make(data);
  t.lap("items");
  if (st) made.set(key, st, value);
  console.log("index: " + name + " (" + text.length + " characters): " + t.text());
  return value;
}

// What to say when an index file could not be read.
async function unreadable(at: Place, e: unknown) {
  return isMissing(e) || (await reachable(at)) ? "An index file could not be read; run Rebuild Index." : message(lost(at));
}

type Source = { name: string; as: string; make: (data: unknown) => unknown };

// What the sources make from their index files, in order; a missing file gives make(null).
// The index is built first when a file is missing. null (after a message) when that fails.
export async function indexFiles(at: Place, sources: Source[]): Promise<any[] | null> {
  const st = await ensure(at, sources.map((s) => s.name), []);
  if (!st) return null;
  try {
    return await Promise.all(sources.map((s, i) => (st[i] ? load(at, s.name, st[i], s.as, s.make) : s.make(null))));
  } catch (e) {
    await window.fail(await unreadable(at, e));
    return null;
  }
}

// The pick items of a large index file (base): read ready-made from the file the language
// servers write next to it (ready: a JSON list of {label, description, detail}) when that one is
// there and no older than base, else made here from base, in slices. null after a message.
export async function largeItems(at: Place, base: string, ready: string, make: any): Promise<Item[] | null> {
  const st = await ensure(at, [base], [ready]);
  if (!st) return null;
  try {
    if (st[1] && st[0] && st[1].mtime >= st[0].mtime - 60000) return await load(at, ready, st[1], "items", (data) => data);
    return await load(at, base, st[0], "items", (data) => make(data, () => sleep(0)));
  } catch (e) {
    await window.fail(await unreadable(at, e));
    return null;
  }
}

// Rebuild Index: the language servers build their index again now, and Open File lists
// the folder's files again. Each part shows its own progress in the status bar.
export async function rebuildIndex(arg?: string) {
  const root = await workspace.root();
  const mine = !!root && (await takes(root));
  if (arg === HANDED) {
    if (!mine) return false;
    await rebuild();
    return true;
  }
  // The key is the JavaScript plugin's too: both rebuild in a folder that is both's.
  const other = root ? handOff(commands, PREFIX, ["tabhan-typescript.rebuildIndex"]) : Promise.resolve(false);
  if (!mine && (await other)) return true;
  await Promise.all([rebuild(), other]);
  return true;
}
async function rebuild() {
  const at = await storageDir("Rebuild Index");
  if (!at) return;
  try {
    await Promise.all([build(at), refreshFiles()]);
    await window.notify("Index rebuilt.");
  } catch (e) {
    await window.fail(failure("Rebuild Index failed: ", e));
  }
}
export const rebuildIndexCommand = commands.register(PREFIX + ".rebuildIndex", rebuildIndex);

// Go to Route: the routes the language servers indexed (routes.json in the storage folder).
// Exported for plugins built on this one, which may dispose of it when they replace it.
export const goToRouteCommand = commands.register(PREFIX + ".goToRoute",
  () => pickFrom("Go to Route", "routes.json", routeItems, "Go to a route by name or path"));

// Opens a PHP file at the line that declares cls. The file opens first and the line is found in
// the editor's text: one read of the file, not two.
export async function openClass(file: string, cls: string) {
  await workspace.open(file);
  const ed = await editor.active();
  const path = ed && ed.document.path;
  // The editor in front is that file (its path may be spelled another way: a link, "./").
  if (!ed || !path || path.split("/").pop() !== file.split("/").pop()) return;
  const line = declarationLine(await ed.document.text(), cls);
  if (line > 1) await ed.reveal(line - 1);
}

// Go to Class: every class Composer's autoload reaches, project and vendor (classes.json in
// the storage folder; classes.items.json holds it as pick items), by its full name; opens the
// file at the declaration.
export async function goToClass() {
  const at = await storageDir("Go to Class");
  if (!at) return;
  const t = timer();
  const items = await largeItems(at, "classes.json", "classes.items.json", classItems);
  if (!items) return;
  t.lap("list");
  const picked = pickLarge(window, items, { placeholder: "Go to a PHP class by name or namespace" });
  t.lap("hand-off");
  console.log("Go to Class: " + items.length + " classes; " + t.text());
  const it = await picked;
  if (it && it.description) await openClass((it.description.startsWith("/") ? "" : at.app) + it.description, it.label);
}
export const goToClassCommand = commands.register(PREFIX + ".goToClass", goToClass);

// Go to Template: every Twig template by the name Twig loads it by (templates.json in the
// storage folder). Go to Bundle: every bundle, opening its class (bundles.json).
// Both are exported for plugins built on this one, which may dispose of them.
async function pickFrom(what: string, name: string, items: (data: unknown) => Located[], placeholder: string) {
  const at = await storageDir(what);
  const read = at && (await indexFiles(at, [{ name, as: "items", make: items }]));
  if (!at || !read) return;
  const it = await window.pick(read[0], { placeholder });
  if (it) await workspace.open(at.app + it.file, { line: it.line + 1 });
}
export const goToTemplateCommand = commands.register(PREFIX + ".goToTemplate",
  () => pickFrom("Go to Template", "templates.json", templateItems, "Go to a Twig template by name"));
export const goToBundleCommand = commands.register(PREFIX + ".goToBundle",
  () => pickFrom("Go to Bundle", "bundles.json", bundleItems, "Go to a bundle by name"));

// Toggle Twig Comment: Mayoi's Toggle Line Comment knows no Twig comment, so
// this wraps the selected lines in {# #}, or unwraps them.
commands.register(PREFIX + ".toggleTwigComment", async () => {
  const root = await workspace.root();
  if (root && (await refused(root, "Toggle Twig Comment"))) return;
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
