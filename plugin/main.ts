// Open File (incl. vendor): a quick-open box over the folder's
// files including the Composer vendor directory, which Mayoi's Quick Open
// leaves out when Git ignores it.
import { commands, events, process, settings, storage, window, workspace } from "mayoi";
import { PREFIX } from "./id.mjs";
import { LIST_SCRIPT, exclude, fileItems, parseList, remember, vendorDir } from "./files.mjs";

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
