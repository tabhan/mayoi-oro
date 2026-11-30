// classes.json in the storage folder, for class pickers: every class file Composer's
// autoload reaches, in the project and the vendor directory. A file's name gives its
// class (PSR-4, PSR-0), so no file is read; the class map adds the rest.
// {psr4: [[prefix, dir, [names]]], map: [[class, file]]}: a PSR-4 class is prefix + name
// with backslashes, in dir/name.php. Paths are relative to the project when inside it.
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { parseMap } = require("./composer");
const { pacer, locked } = require("./files");

const CLASS_FILE = /^[A-Z]\w*\.php$/;
const SKIP = new Set(["node_modules", "Resources"]);

// Names ("Sub/Name") of the class files under dir, leaving out the folders in stop. The
// folders are listed in slices of a few ms with a pause after each (pause: a pacer): that is
// faster than awaiting every folder, and no request waits longer than a slice.
async function walk(dir, stop, out, pause) {
  const todo = [[dir, "", 0]];
  while (todo.length) {
    const [d, rel, depth] = todo.pop();
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { continue; }
    for (const e of ents) {
      if (e.isFile()) { if (CLASS_FILE.test(e.name)) out.push(rel + e.name.slice(0, -4)); continue; }
      if (e.name.startsWith(".") || SKIP.has(e.name) || depth > 24) continue;
      const p = path.join(d, e.name);
      if (stop.has(p)) continue;
      if (e.isDirectory()) todo.push([p, rel + e.name + "/", depth + 1]);
      else if (e.isSymbolicLink()) {
        let st = null;
        try { st = fs.statSync(p); } catch (x) { /* dangling */ }
        if (st && st.isDirectory()) todo.push([p, rel + e.name + "/", depth + 1]);
        else if (st && st.isFile() && CLASS_FILE.test(e.name)) out.push(rel + e.name.slice(0, -4));
      }
    }
    if (pause) await pause(); // keep answering requests
  }
  return out;
}

async function list(index) {
  const al = index.autoload;
  const pause = pacer();
  const relp = (f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r.split(path.sep).join("/"); };
  const roots = new Set();
  for (const dirs of al.psr4.values()) for (const d of dirs) roots.add(path.resolve(d));
  const psr4 = [], seen = new Set();
  for (const [prefix, dirs] of al.psr4) {
    for (const d of dirs) {
      const dir = path.resolve(d);
      const stop = new Set(roots);
      stop.delete(dir);
      const names = (await walk(dir, stop, [], pause)).sort();
      if (!names.length) continue;
      for (const n of names) seen.add(path.join(dir, n + ".php"));
      psr4.push([prefix, relp(dir), names]);
    }
  }
  psr4.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1));
  const map = [];
  const add = (cls, file) => { if (!seen.has(file)) { seen.add(file); map.push([cls, relp(file)]); } };
  // PSR-0: the whole class name is the path below the folder, with _ as a separator too.
  const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch (e) { return null; } };
  const cdir = path.join(al.vendor, "composer");
  for (const [prefix, dirs] of parseMap(read(path.join(cdir, "autoload_namespaces.php")), al.vendor, index.root)) {
    for (const d of dirs) {
      for (const n of await walk(path.resolve(d), new Set(), [], pause)) {
        const cls = [n.split("/").join("\\"), n.split("/").join("_")].find((c) => c.startsWith(prefix));
        if (cls) add(cls, path.join(path.resolve(d), n + ".php"));
      }
    }
  }
  for (const [cls, files] of parseMap(read(path.join(cdir, "autoload_classmap.php")), al.vendor, index.root)) add(cls, path.resolve(files[0]));
  map.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return { psr4, map };
}

// classes.items.json: the list as the class picker's items, [{label: class, description: file}].
// The plugin shows them as they are: making 100,000 items is slow in its interpreted JavaScript.
const ITEMS = "classes.items.json";
function items(l) {
  const out = [];
  for (const [prefix, dir, names] of l.psr4) for (const n of names) out.push({ label: prefix + n.split("/").join("\\"), description: dir + "/" + n + ".php" });
  for (const [cls, file] of l.map) out.push({ label: cls, description: file });
  return out;
}
async function writeItems(dir, l) {
  const file = path.join(dir, ITEMS), tmp = file + "." + process.pid + ".tmp";
  await fs.promises.writeFile(tmp, JSON.stringify(items(l)));
  await fs.promises.rename(tmp, file);
}

// The files of the list this server made last, as hashes of their paths: whether a saved file
// is in the list is asked on every save of a PHP file.
let known = null;
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function remember(index, l) {
  const set = new Set();
  for (const [, dir, names] of l.psr4) for (const n of names) set.add(hash(dir + "/" + n + ".php"));
  for (const [, file] of l.map) set.add(hash(file));
  known = { root: index.root, set };
}
// Whether file is in the list this server made (false when it made none yet).
function listed(index, file) {
  if (!known || known.root !== index.root || !file) return false;
  const r = path.relative(index.root, file);
  return known.set.has(hash(r.startsWith("..") ? file : r.split(path.sep).join("/")));
}

const count = (l) => l.map.length + l.psr4.reduce((n, p) => n + p[2].length, 0);

// Writes dir/classes.json when its content changed (classes.hash holds the hash of what
// is there, so the old list is not read to compare). Several servers share the
// folder: one lists at a time (classes.lock holds its process id; a lock whose process is
// gone, or that is a minute old, is left over and does not count), and with since (a time in ms)
// a list another server wrote after it is taken as this one's.
async function write(index, dir, since) {
  const file = path.join(dir, "classes.json"), lock = path.join(dir, "classes.lock"), sum = path.join(dir, "classes.hash");
  const mtime = (f) => { try { return fs.statSync(f).mtimeMs; } catch (e) { return 0; } };
  for (let i = 0; i < 300 && locked(lock); i++) await new Promise((r) => setTimeout(r, 200)); // another server is listing
  if (since && Math.max(mtime(file), mtime(sum)) >= since) return false;
  try { fs.writeFileSync(lock, String(process.pid)); } catch (e) { return false; }
  try {
    const t = Date.now();
    const l = await list(index);
    remember(index, l);
    const text = JSON.stringify(l);
    const hash = crypto.createHash("sha1").update(text).digest("hex");
    let old = null;
    try { old = fs.readFileSync(sum, "utf8"); } catch (e) { /* none yet */ }
    if (old === hash && fs.existsSync(file)) {
      if (!fs.existsSync(path.join(dir, ITEMS))) await writeItems(dir, l);
      // The list was made and is the same: its time says so to the servers that wait to make it too.
      const now = new Date();
      try { fs.utimesSync(sum, now, now); } catch (e) { /* they list again */ }
      return false;
    }
    const tmp = file + "." + process.pid + ".tmp";
    await fs.promises.writeFile(tmp, text);
    await fs.promises.rename(tmp, file);
    await writeItems(dir, l);
    await fs.promises.writeFile(sum, hash);
    index.log("listed " + count(l) + " classes in " + (Date.now() - t) + " ms");
    return true;
  } finally {
    try { fs.unlinkSync(lock); } catch (e) { /* gone */ }
  }
}

module.exports = { list, write, count, items, listed };
