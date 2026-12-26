// Open File (incl. vendor): a quick-open box over the folder's
// files including the Composer vendor directory, which Mayoi's Quick Open
// leaves out when Git ignores it.
import { commands, events, process, settings, storage, window, workspace } from "mayoi";
import { chosen } from "./active.mjs";
import { appDirs } from "./apps.mjs";
import { HANDED, handOff } from "./handoff.mjs";
import { PREFIX } from "./id.mjs";
import { LIST_NODE, LIST_SCRIPT, excludeEre, fileItems, parseListing, remember, vendorDir } from "./files.mjs";
import { LAUNCHER } from "./launch.mjs";
import { createRunner } from "./node.mjs";
import { pickLarge, timer } from "./pick.mjs";
import { CHECK, asked, forLanguage, missing, missingKey, npmError, report, shouldAsk, wanted } from "./programs.mjs";

// Runs scripts on the folder's machine: with sh, or with node itself where there is no sh (Windows).
// Exported for plugins built on this one.
export const runner = createRunner((command: string, args: string[], opts: unknown) => process.run(command, args, opts), LAUNCHER, PREFIX);

const RECENT = "recentFiles";
type Item = { label: string };
// A folder's files as pick items: Git's files and the vendor directory's, each sorted. version
// changes when Composer installs; excludes is what was left out; items is the list last shown.
type List = { project: Item[]; vendor: Item[]; version: string; excludes: string; at: number; items?: Item[]; itemsKey?: string };
const lists = new Map<string, List>(); // folder -> its files
const loading = new Map<string, { full: boolean; done: Promise<List> }>();
const vendors = new Map<string, Promise<string>>(); // folder -> its vendor directory

function vendorOf(root: string) {
  let v = vendors.get(root);
  if (!v) {
    v = appDirs(workspace, root, "composer.json").then((dirs: string[]) => {
      const app = dirs.length && dirs[0] ? dirs[0] + "/" : "";
      return workspace.readFile(root + "/" + app + "composer.json").then((text: string) => app + vendorDir(text), () => app + "vendor");
    });
    vendors.set(root, v);
  }
  return v;
}

// Runs the listing script in root (process.run runs there; paths are relative to it).
async function listing(root: string, parts: string, ere: string) {
  const t = timer();
  const vendor = await vendorOf(root);
  const r = await runner.twin(["-c", LIST_SCRIPT, PREFIX, vendor, parts, ere], LIST_NODE, [vendor, parts, ere], { cwd: root, timeout: 120000 });
  if (r.code !== 0 || !r.stdout) throw new Error(r.stderr.trim() || "listing files failed");
  t.lap("list");
  const out = parseListing(r.stdout);
  t.lap("parse");
  console.log("Open File: listed " + parts + " (" + ((out.project || []).length + (out.vendor || []).length) + " files, "
    + r.stdout.length + " characters): " + t.text());
  return out;
}

// Lists the files of root. Unless full is set, the vendor directory's files are kept while
// Composer did not install or update: they are most of the list and seldom change.
async function load(root: string, full: boolean): Promise<List> {
  const ere = excludeEre(settings.get("openFileExcludes"));
  const old = lists.get(root);
  const keep = !full && old && old.excludes === ere ? old : null;
  const out = await listing(root, keep ? "project" : "project vendor", ere);
  let vendor = keep ? keep.vendor : out.vendor || [];
  if (keep && out.version !== keep.version) vendor = (await listing(root, "vendor", ere)).vendor || [];
  const list = { project: out.project || [], vendor, version: out.version, excludes: ere, at: Date.now() };
  lists.set(root, list);
  return list;
}

function loadOnce(root: string, full: boolean): Promise<List> {
  const now = loading.get(root);
  if (now && (now.full || !full)) return now.done;
  const run = { full, done: (now ? now.done.catch(() => null) : Promise.resolve(null)).then(() => load(root, full)) };
  run.done.then(() => {}, () => {}).then(() => { if (loading.get(root) === run) loading.delete(root); });
  loading.set(root, run);
  return run.done;
}

// The file list: cached per folder. Once it is a minute old, Git's part is listed again in the
// background (and the vendor directory's when Composer ran).
async function files(root: string): Promise<List> {
  const list = lists.get(root);
  if (!list || list.excludes !== excludeEre(settings.get("openFileExcludes"))) {
    return window.progress("Listing the folder's files…", () => loadOnce(root, true));
  }
  if (Date.now() - list.at > 60000) loadOnce(root, false).catch((e) => console.error(String(e)));
  return list;
}

// The recent files of a folder, kept in memory and stored when they change.
const recents = new Map<string, string[]>();
function recent(root: string): string[] {
  let r = recents.get(root);
  if (!r) {
    r = storage.get<string[]>(RECENT, { folder: true }) || [];
    recents.set(root, r);
  }
  return r;
}

// ---- Where the plugin works ----

// The setting "active" for root: the folder's file, read on the folder's machine each time, else the person's.
export async function activeMode(root: string): Promise<string> {
  let text = "";
  try { text = await workspace.readFile(root + "/.mayoi/settings.json"); } catch (e) { /* no such file */ }
  return chosen(text, settings.get("active"), PREFIX);
}

// What "automatic" means for what the plugin does unasked (notes files, looks for programs, lists): a Composer
// project, or a folder where a PHP file was opened. A plugin built on this one sets its own, as it loads.
let detect = async (root: string, language: string) =>
  language === "php" || openedLanguages(root).has("php") || (await composerProject(root));
let need = "a PHP project: a composer.json, or a PHP file opened";
export function onlyIn(test: (root: string, language: string) => Promise<boolean>, what: string) {
  detect = test;
  need = what;
}
export async function applies(root: string, language: string) {
  const mode = await activeMode(root);
  return mode === "automatic" ? detect(root, language) : mode === "on";
}

// Whether root has the plugin off, after saying so: what is the command asked for.
export async function refused(root: string, what: string) {
  if (await off(root, what)) return true;
  if (await applies(root, "")) return false;
  await window.notify(what + " needs " + need + ".");
  return true;
}
export async function off(root: string, what: string) {
  if ((await activeMode(root)) !== "off") return false;
  await window.notify(what + " is off in this folder: the setting plugins." + PREFIX + ".active is \"off\".");
  return true;
}

// The languages of the files opened in each folder since the plugin started: a language server
// runs for a language once a file of it was opened. Exported for plugins built on this one.
const opened = new Map<string, Set<string>>();
export function openedLanguages(root: string): Set<string> {
  let s = opened.get(root);
  if (!s) opened.set(root, (s = new Set()));
  return s;
}

for (const name of ["editor.open", "editor.focus"] as const) {
  events.on(name, async (e) => {
    const root = await workspace.root();
    if (!root) return;
    const fresh = !!e.language && !openedLanguages(root).has(e.language);
    if (fresh) openedLanguages(root).add(e.language);
    if (!(await applies(root, e.language || ""))) return;
    if (fresh) checkPrograms(false, e.language);
    if (!e.path || !e.path.startsWith(root + "/")) return;
    const rel = e.path.slice(root.length + 1), now = recent(root);
    if (now[0] === rel) return; // a switch back to the file on top: nothing to store
    const next = remember(now, rel);
    recents.set(root, next);
    storage.set(RECENT, next, { folder: true });
  });
}

// Open File (incl. vendor). Exported, with the registrations, for plugins built on this one: they
// may call it from their own commands, or dispose of a command they replace.
export async function openFile() {
  try {
    const root = await workspace.root();
    if (!root) throw new Error("No folder is open");
    if (await off(root, "Open File")) return;
    const t = timer();
    const c = await files(root);
    t.lap("list");
    const key = recent(root).join("\n");
    if (!c.items || c.itemsKey !== key) {
      c.items = fileItems(c.project, c.vendor, recent(root));
      c.itemsKey = key;
    }
    t.lap("items");
    const picked = pickLarge(window, c.items, { placeholder: "Open a file, vendor included" });
    t.lap("hand-off");
    console.log("Open File: " + c.items.length + " files; " + t.text());
    const it = await picked;
    if (it) await workspace.open(it.label);
  } catch (e) {
    await window.fail(String(e instanceof Error ? e.message : e));
  }
}
// The command: its key is also the one of other plugins (handoff.mjs).
async function openFileKey(arg?: string) {
  const root = await workspace.root();
  const mine = !!root && (await applies(root, ""));
  if (arg === HANDED && !mine) return false;
  if (arg !== HANDED && root && !mine && (await handOff(commands, PREFIX, [".openFile"]))) return true;
  if (root && (await refused(root, "Open File"))) return true;
  await openFile();
  return true;
}
export const openFileCommand = commands.register(PREFIX + ".openFile", openFileKey);

// Lists the folder's files again, now, vendor directory included. Exported like openFile.
export async function refreshFiles() {
  const root = await workspace.root();
  if (!root) return;
  vendors.delete(root);
  await window.progress("Listing the folder's files…", () => loadOnce(root, true));
}
export const refreshFilesCommand = commands.register(PREFIX + ".refreshFiles", async () => {
  const root = await workspace.root();
  if (root && !(await refused(root, "Refresh File List"))) await refreshFiles();
});

// ---- The programs the plugin needs on the folder's machine ----

type Program = { name: string; label: string; setting: string; packages: string[]; what: string; languages: string[] };
const programs: Program[] = [];

// Adds programs to look for as a folder opens. Exported for plugins built on this one, which
// call it as they load.
export function requirePrograms(list: Program[]) {
  programs.push(...list);
}
requirePrograms([{ name: "intelephense", label: "Intelephense", setting: "path", packages: ["intelephense"], what: "PHP", languages: ["php"] }]);

// node -e <script> <args> on the folder's machine, with the node the servers' launcher finds.
function node(root: string, script: string, args: string[], timeout: number) {
  return runner.node(script, args, { cwd: root, timeout });
}

const ASKED = "missingProgramsPrompts";
let checking = false;
const looked = new Set<string>(); // folder + language looked at since the plugin started

// Looks for the programs on the folder's machine: all of them, or those serving language. When
// some are missing it says so and offers to install those npm brings. Unasked (ask not set) it
// looks once per folder while the plugin runs, one check after the other, and a notification
// that went unanswered comes back the next times the folder opens (shouldAsk).
let checks: Promise<void> = Promise.resolve();
export function checkPrograms(ask = false, language = "") {
  if (ask) return check(true, "");
  if (language && !forLanguage(programs, language).length) return Promise.resolve();
  checks = checks.then(() => check(false, language)).catch((e) => console.error(String(e)));
  return checks;
}

async function check(ask: boolean, language: string) {
  const root = await workspace.root();
  if (!root || checking) return;
  if (!ask) {
    if (looked.has(root + "\n") || looked.has(root + "\n" + language)) return;
    // Every program in a Composer project; elsewhere only what serves the file just opened.
    if ((await composerProject(root)) ? language : !language) return;
    if (checking) return;
    looked.add(root + "\n" + language);
  }
  checking = true;
  try {
    const list = wanted(forLanguage(programs, language), settings.all());
    if (!list.length) return;
    const r = await node(root, CHECK, [JSON.stringify(list.map((p: { program: string }) => p.program))], 30000);
    if (r.code !== 0) {
      if (ask) await window.fail(r.stderr.trim() || "node was not found");
      return; // no node: the servers' own messages say so
    }
    const env = JSON.parse(r.stdout);
    const miss = missing(list, env.found);
    const key = missingKey(miss);
    const before = storage.get<Record<string, number>>(ASKED, { folder: true });
    if (!miss.length) {
      if (before && Object.keys(before).length) storage.set(ASKED, {}, { folder: true });
      if (ask) await window.notify("The language servers are installed.");
      return;
    }
    if (!ask && !shouldAsk(before, key)) return;
    // Kept only once the notification went unanswered, never before it showed.
    const unanswered = () => { if (!ask) storage.set(ASKED, asked(before, key), { folder: true }); };
    const { message, packages } = report(miss, (await workspace.isRemote()) ? env.host : "");
    if (!packages.length || !env.npm) {
      await window.notify(message + (packages.length ? " Install with: npm install -g " + packages.join(" ") : ""));
      unanswered();
      return;
    }
    if (!(await window.notify(message, { action: "Install" }))) {
      unanswered();
      return;
    }
    // npm with node's folder on its PATH: its "#!/usr/bin/env node" line may find none otherwise.
    // On Windows npm is npm.cmd, which only a shell starts.
    const run = "const path = require('path'); const env = Object.assign({}, process.env, { PATH: path.dirname(process.execPath) + path.delimiter + (process.env.PATH || '') });"
      + " const bat = /\\.(cmd|bat)$/i.test(process.argv[1]);"
      + " const r = require('child_process').spawnSync(bat ? '\"' + process.argv[1] + '\"' : process.argv[1], process.argv.slice(2), { stdio: 'inherit', env, shell: bat });"
      + " process.exit(r.status === null ? 1 : r.status);";
    const done = await window.progress("Installing " + packages.join(", ") + "…",
      () => node(root, run, [env.npm, "install", "-g"].concat(packages), 600000));
    if (done.code !== 0) {
      await window.fail("npm install -g " + packages.join(" ") + " failed: " + npmError(done.stderr, done.stdout));
      return;
    }
    if (before && Object.keys(before).length) storage.set(ASKED, {}, { folder: true });
    // A plugin cannot restart a language server: the list of Show Language Servers can.
    if (await window.notify("Installed. Restart the language servers, or reopen the folder, to use them.", { action: "Show Language Servers" })) {
      await commands.run("plugins.languageServers").catch(() => {});
    }
  } catch (e) {
    if (ask) await window.fail(String(e instanceof Error ? e.message : e));
    else console.error(String(e));
  } finally {
    checking = false;
  }
}
export const installServersCommand = commands.register(PREFIX + ".installServers", async () => {
  const root = await workspace.root();
  if (root && (await refused(root, "Install Missing Language Servers"))) return;
  await checkPrograms(true);
});

// Whether the folder is a Composer project (it has a composer.json): only there the plugin looks
// for its programs and lists the files before it is asked to. Exported for plugins built on this one.
const composer = new Map<string, Promise<boolean>>();
// composer.json saved: the folder may have become a project, or stopped being one.
events.on("editor.didSave", async (e) => {
  if (e.path && e.path.endsWith("/composer.json")) composer.clear();
});
export function composerProject(root: string): Promise<boolean> {
  let c = composer.get(root);
  if (!c) {
    c = appDirs(workspace, root, "composer.json").then((dirs: string[]) => dirs.length > 0);
    composer.set(root, c);
  }
  return c;
}

// As the plugin starts (after the plugins built on this one added their programs) and as the
// window's folder changes. In a Composer project: looks for the programs, and a little later
// lists the files, so that the first Open File has them.
async function folderOpened() {
  const root = await workspace.root();
  if (!root) return;
  let open: string[] = [];
  try {
    open = (await workspace.documents()).map((d: { language?: string }) => d.language || "").filter(Boolean);
  } catch (e) { /* none open */ }
  for (const l of open) openedLanguages(root).add(l);
  if (!(await applies(root, open.includes("php") ? "php" : ""))) return;
  if (!(await composerProject(root))) {
    for (const l of [...openedLanguages(root)]) await checkPrograms(false, l);
    return;
  }
  checkPrograms();
  setTimeout(async () => {
    if ((await workspace.root()) === root && !lists.has(root)) loadOnce(root, true).catch((e) => console.error(String(e)));
  }, 3000);
}
setTimeout(folderOpened, 2000);
events.on("workspace.changed", folderOpened);
