// Open File (incl. vendor): a quick-open box over the folder's
// files including the Composer vendor directory, which Mayoi's Quick Open
// leaves out when Git ignores it.
import { commands, events, process, settings, storage, window, workspace } from "mayoi";
import { PREFIX } from "./id.mjs";
import { LIST_SCRIPT, exclude, fileItems, parseList, remember, vendorDir } from "./files.mjs";
import { LAUNCHER } from "./launch.mjs";
import { CHECK, missing, missingKey, npmError, report, wanted } from "./programs.mjs";

const RECENT = "recentFiles";
type List = { all: string[]; paths: string[]; at: number };
const lists = new Map<string, List>(); // folder -> its files
const loading = new Map<string, Promise<List>>();

// Lists the files of root; paths are relative to it, and process.run runs there.
async function load(root: string): Promise<List> {
  let composer = "";
  try { composer = await workspace.readFile(root + "/composer.json"); } catch (e) { /* none */ }
  const vendor = vendorDir(composer);
  const r = await process.run("sh", ["-c", LIST_SCRIPT, PREFIX, vendor], { cwd: root, timeout: 120000 });
  if (r.code !== 0 && !r.stdout) throw new Error(r.stderr || "listing files failed");
  const all = parseList(r.stdout);
  const list = { all, paths: exclude(all, settings.get("openFileExcludes")), at: Date.now() };
  lists.set(root, list);
  return list;
}

function loadOnce(root: string) {
  let p = loading.get(root);
  if (!p) {
    p = load(root).finally(() => loading.delete(root));
    loading.set(root, p);
  }
  return p;
}

// The file list: cached per folder, refreshed in the background once older than a minute.
async function files(): Promise<List> {
  const root = await workspace.root();
  if (!root) throw new Error("No folder is open");
  const list = lists.get(root);
  if (!list) return window.progress("Listing files", () => loadOnce(root));
  if (Date.now() - list.at > 60000) loadOnce(root).catch((e) => console.error(String(e)));
  return list;
}

function recent(): string[] {
  return storage.get<string[]>(RECENT, { folder: true }) || [];
}

async function relative(path: string) {
  const root = await workspace.root();
  return root && path.startsWith(root + "/") ? path.slice(root.length + 1) : null;
}

settings.onChange(() => {
  for (const l of lists.values()) l.paths = exclude(l.all, settings.get("openFileExcludes"));
});

for (const name of ["editor.open", "editor.focus"] as const) {
  events.on(name, async (e) => {
    const rel = await relative(e.path);
    if (rel) storage.set(RECENT, remember(recent(), rel), { folder: true });
  });
}

// Open File (incl. vendor). Exported, with the registrations, for plugins built on this one: they
// may call it from their own commands, or dispose of a command they replace.
export async function openFile() {
  try {
    const c = await files();
    const it = await window.pick(fileItems(c.paths, recent()), { placeholder: "Open a file, vendor included" });
    if (it) await workspace.open(it.label);
  } catch (e) {
    await window.fail(String(e));
  }
}
export const openFileCommand = commands.register(PREFIX + ".openFile", openFile);

// Lists the folder's files again, now. Exported like openFile.
export async function refreshFiles() {
  const root = await workspace.root();
  if (root) await window.progress("Listing files", () => loadOnce(root));
}
export const refreshFilesCommand = commands.register(PREFIX + ".refreshFiles", refreshFiles);

// ---- The programs the plugin needs on the folder's machine ----

type Program = { name: string; label: string; setting: string; packages: string[]; what: string };
const programs: Program[] = [];

// Adds programs to look for as a folder opens. Exported for plugins built on this one, which
// call it as they load.
export function requirePrograms(list: Program[]) {
  programs.push(...list);
}
requirePrograms([{ name: "intelephense", label: "Intelephense", setting: "path", packages: ["intelephense"], what: "PHP" }]);

// node -e <script> <args> on the folder's machine, with the node the servers' launcher finds.
function node(root: string, script: string, args: string[], timeout: number) {
  return process.run("sh", ["-c", LAUNCHER, PREFIX, script].concat(args), { cwd: root, timeout });
}

const ASKED = "missingProgramsAsked";
let checking = false;

// Looks for the programs on the folder's machine. When some are missing it says so, once per
// folder and set of missing programs unless ask is set, and offers to install those npm brings.
export async function checkPrograms(ask = false) {
  const root = await workspace.root();
  if (!root || checking) return;
  checking = true;
  try {
    const list = wanted(programs, settings.all());
    const r = await node(root, CHECK, [JSON.stringify(list.map((p: { program: string }) => p.program))], 30000);
    if (r.code !== 0) {
      if (ask) await window.fail(r.stderr.trim() || "node was not found");
      return; // no node: the servers' own messages say so
    }
    const env = JSON.parse(r.stdout);
    const miss = missing(list, env.found);
    const key = missingKey(miss);
    if (!miss.length) {
      storage.set(ASKED, "", { folder: true });
      if (ask) await window.notify("The language servers are installed.");
      return;
    }
    if (!ask && storage.get<string>(ASKED, { folder: true }) === key) return;
    storage.set(ASKED, key, { folder: true });
    const { message, packages } = report(miss, (await workspace.isRemote()) ? env.host : "");
    if (!packages.length || !env.npm) {
      await window.notify(message + (packages.length ? " Install with: npm install -g " + packages.join(" ") : ""));
      return;
    }
    if (!(await window.notify(message, { action: "Install" }))) return;
    // npm with node's folder on its PATH: its "#!/usr/bin/env node" line may find none otherwise.
    const run = "const path = require('path'); const env = Object.assign({}, process.env, { PATH: path.dirname(process.execPath) + path.delimiter + (process.env.PATH || '') });"
      + " const r = require('child_process').spawnSync(process.argv[1], process.argv.slice(2), { stdio: 'inherit', env }); process.exit(r.status === null ? 1 : r.status);";
    const done = await window.progress("Installing " + packages.join(", ") + "…",
      () => node(root, run, [env.npm, "install", "-g"].concat(packages), 600000));
    if (done.code !== 0) {
      await window.fail("npm install -g " + packages.join(" ") + " failed: " + npmError(done.stderr, done.stdout));
      return;
    }
    storage.set(ASKED, "", { folder: true });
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
export const installServersCommand = commands.register(PREFIX + ".installServers", () => checkPrograms(true));

// As the plugin starts (after the plugins built on this one added their programs) and as
// the window's folder changes.
setTimeout(() => checkPrograms(), 2000);
events.on("workspace.changed", () => checkPrograms());
