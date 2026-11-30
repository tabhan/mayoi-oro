// Open File (incl. vendor) and Open Class: quick-open boxes over the folder's
// files including the Composer vendor directory, which Mayoi's Quick Open
// leaves out when Git ignores it.
import { commands, events, process, settings, storage, window, workspace } from "mayoi";
import { PREFIX } from "./id.mjs";
import { LIST_SCRIPT, classItems, classLine, fileItems, parseList, remember, vendorDir } from "./files.mjs";

const RECENT = "recentFiles";
let cache: { root: string; paths: string[]; vendor: string; at: number } | null = null;
let loading: Promise<void> | null = null;

async function load(root: string) {
  let composer = "";
  try { composer = await workspace.readFile("composer.json"); } catch (e) { /* none */ }
  const vendor = vendorDir(composer);
  const r = await process.run("sh", ["-c", LIST_SCRIPT, PREFIX, vendor], { timeout: 120000 });
  if (r.code !== 0 && !r.stdout) throw new Error(r.stderr || "listing files failed");
  cache = { root, paths: parseList(r.stdout, settings.get<string[]>("openFileExcludes") || []), vendor, at: Date.now() };
}

// The file list: cached per folder, refreshed in the background once older than a minute.
async function files() {
  const root = await workspace.root();
  if (!root) throw new Error("No folder is open");
  if (!cache || cache.root !== root) {
    await window.progress("Listing files", () => (loading = load(root)).finally(() => (loading = null)));
  } else if (Date.now() - cache.at > 60000 && !loading) {
    loading = load(root).catch((e) => console.error(String(e))).finally(() => (loading = null));
  }
  return cache!;
}

function recent(): string[] {
  return storage.get<string[]>(RECENT, { folder: true }) || [];
}

async function relative(path: string) {
  const root = await workspace.root();
  return root && path.startsWith(root + "/") ? path.slice(root.length + 1) : null;
}

settings.onChange(() => { cache = null; });

events.on("editor.open", async (e) => {
  const rel = await relative(e.path);
  if (rel) storage.set(RECENT, remember(recent(), rel), { folder: true });
});

commands.register(PREFIX + ".openFile", async () => {
  try {
    const c = await files();
    const it = await window.pick(fileItems(c.paths, recent()), { placeholder: "Open a file, vendor included" });
    if (it) await workspace.open(it.path);
  } catch (e) {
    await window.fail(String(e));
  }
});

commands.register(PREFIX + ".openClass", async () => {
  try {
    const c = await files();
    const it = await window.pick(classItems(c.paths, c.vendor, recent()), { placeholder: "Open a PHP class" });
    if (!it) return;
    let line = 0;
    try { line = classLine(await workspace.readFile(it.path), it.label); } catch (e) { /* open at the top */ }
    await workspace.open(it.path, line ? { line } : undefined);
  } catch (e) {
    await window.fail(String(e));
  }
});

commands.register(PREFIX + ".refreshFiles", async () => {
  const root = await workspace.root();
  if (root) await window.progress("Listing files", () => load(root));
});
