// The static index of service definitions, parameters and references.
"use strict";
const fs = require("fs");
const path = require("path");
const { Autoload } = require("./composer");
const { discover } = require("./discover");
const yaml = require("./yaml");
const xml = require("./xml");
const phpconfig = require("./phpconfig");
const php = require("./php");
const routes = require("./routes");
const twig = require("./twig");
const platform = require("./platform");
const { MAX_SIZE, readStat, pacer, each, locked } = require("./files");

function safe(p, text, log, file) {
  try { return p(text); } catch (e) { log("cannot parse " + file + ": " + e.message); return null; }
}

// Joins {defs, refs} and {routes, imports} results into {defs, refs}.
function merge(a, b) {
  const out = { defs: a ? a.defs.slice() : [], refs: a ? a.refs : [] };
  if (b) out.defs.push(...b.routes, ...b.imports);
  return a || (b && (b.routes.length || b.imports.length)) ? out : null;
}

const ROUTING_YAML = /^[ \t]+(path|resource)\s*:|^[^\s#][^\n]*:\s*\{[^\n]*\b(path|resource)\s*:/m;

function parserFor(file) {
  if (/\.ya?ml$/.test(file)) {
    return (t) => merge(/^\s*(services|parameters)\s*:/m.test(t) ? yaml.parse(t) : null,
      ROUTING_YAML.test(t) ? routes.yamlRoutes(t, file) : null);
  }
  if (/\.xml$/.test(file)) {
    return (t) => merge(/<(service|parameter|prototype)\b/.test(t) ? xml.parse(t) : null, /<routes\b/.test(t) ? routes.xmlRoutes(t) : null);
  }
  if (/\.php$/.test(file)) {
    return (t) => {
      const r = routes.phpRoutes(t);
      const a = routes.attributeRoutes(t);
      return merge(phpconfig.isConfig(t) ? phpconfig.parse(t) : null,
        { routes: r.routes.concat(a.routes, twig.extensions(t)), imports: r.imports });
    };
  }
  return null;
}

const drop = (map, k, v) => {
  const l = map.get(k);
  if (!l) return;
  const i = l.indexOf(v);
  if (i >= 0) l.splice(i, 1);
  if (!l.length) map.delete(k);
};

// The names a file defines (not their places): a change of them changes what the usage scan finds.
function names(info) {
  if (info.sig === undefined) {
    info.sig = info.defs.map((d) => d.type + ":" + d.id).concat((info.plat || []).map((d) => d.kind + ":" + d.name)).join("\n");
  }
  return info.sig;
}

// The lookup maps, made from the files by _rebuild and kept up to date by _apply. They are
// read through the properties of the same names, which first take in what changed (_sync).
const MAPS = ["services", "params", "classes", "prototypes", "serviceRefs", "paramRefs", "twig", "_platform",
  "routes", "routesByController", "routeImports", "routeFiles", "routeDirs"];

class Index {
  constructor(root, log) {
    this.root = root;
    this.log = log || (() => {});
    this.files = new Map(); // file -> {mtime, size, defs, refs, plat}
    this.open = new Map(); // file -> text of documents open in this server
    this.dirs = new Map(); // config dir -> mtime
    this.ready = null; // the promise of the build under way or done
    this.isReady = false; // a build has finished: the maps can be read
    this.checked = 0;
    this.autoload = null;
    this.bundles = [];
    this.namesGen = 0; // counts the changes of the names the files define
    this.saves = 0; // counts the news that files may have changed on disk (a save in any server)
    this._gen = 0; // counts the changes of platform entries; _kinds: kind -> the count at its last change
    this._kinds = new Map();
    this._kindBase = 0;
    this._m = emptyMaps(); // nothing is found before the first build
    this._live = false; // the maps exist: a parsed file goes into them at once
    this._seq = new Map(); // file -> its place in the order of the files
    this._count = 0;
    this._dirty = new Set(); // open documents whose text changed since it was parsed
    this._routed = new Set(); // files with routes or routing imports
    this._routesDirty = false;
    this._usageDirty = new Set(); // files the usage scan has to read again
    this._usageNew = new Set(); // saved files in the scan's folders, which it may not know yet
    // A file that keeps what the files held, by their time and size, so that the next
    // start (and the other servers of the folder) parse only what changed. null: none.
    this.cacheFile = null;
    this.parsed = 0; // files read and parsed by the last build
  }

  // The parse cache: file -> [mtime, size, defs, refs, plat]. While another server builds
  // the first index of the folder (index.lock), this one waits for the cache it writes.
  async _loadCache() {
    this._cache = null;
    this._lock = null;
    if (!this.cacheFile) return;
    const lock = this.cacheFile + ".lock";
    if (!fs.existsSync(this.cacheFile)) {
      for (let i = 0; i < 300 && locked(lock, 60000) && !fs.existsSync(this.cacheFile); i++) await new Promise((r) => setTimeout(r, 100));
      if (!fs.existsSync(this.cacheFile)) {
        try { fs.writeFileSync(lock, String(process.pid)); this._lock = lock; } catch (e) { /* build without it */ }
        return;
      }
    }
    try {
      const c = JSON.parse(await fs.promises.readFile(this.cacheFile, "utf8"));
      if (c.v === CACHE_VERSION && c.root === this.root) this._cache = new Map(c.files.map((x) => [x[0], x]));
    } catch (e) { this.log("cannot read " + path.basename(this.cacheFile) + ": " + e.message); }
  }

  // Writes the parse cache (and ends the wait of the servers that started with this one).
  async saveCache() {
    if (!this.cacheFile || !this.isReady && !this._live) return;
    try {
      const pause = pacer();
      const parts = [];
      for (const [file, x] of [...this.files]) {
        if (x.mtime < 0) continue; // an open document's text, not the file's
        const own = (k, v) => (k === "file" && v === file ? undefined : v);
        parts.push(JSON.stringify([file, x.mtime, x.size, x.defs, x.refs, x.plat], own));
        await pause();
      }
      const tmp = this.cacheFile + "." + process.pid + ".tmp";
      await fs.promises.writeFile(tmp, "{\"v\":" + CACHE_VERSION + ",\"root\":" + JSON.stringify(this.root) + ",\"files\":[" + parts.join(",") + "]}");
      await fs.promises.rename(tmp, this.cacheFile);
    } catch (e) { this.log("cannot write " + path.basename(this.cacheFile) + ": " + e.message); }
    this._unlock();
  }

  _unlock() {
    if (this._lock) try { fs.unlinkSync(this._lock); } catch (e) { /* gone */ }
    this._lock = null;
  }

  // Builds the index once. A failed build is tried again, at the earliest 5 s later.
  build() {
    if (this.ready && this._failed && Date.now() - this._failed > 5000) this.ready = null;
    if (!this.ready) {
      this._failed = 0;
      this.ready = this._build().then(() => { this.isReady = true; }, (e) => { this._failed = Date.now(); throw e; });
      this.ready.catch(() => {});
    }
    return this.ready;
  }

  // Builds everything again from nothing: bundles, config folders and files. The index
  // answers from what it has until the new one is complete.
  rebuildAll() {
    if (!this.isReady) { if (this._failed) this._failed = 1; return this.build(); }
    if (this._rebuilding) return this._rebuilding;
    const next = new Index(this.root, this.log);
    next.open = this.open;
    this._rebuilding = next._build().then(() => this._adopt(next)).finally(() => { this._rebuilding = null; });
    return this._rebuilding;
  }

  // Takes over what another index built.
  _adopt(next) {
    for (const k of ["files", "dirs", "autoload", "bundles", "viewDirs", "twigPaths", "_m", "_seq", "_count", "_routed", "_routesDirty", "_sorted", "parsed"]) this[k] = next[k];
    this.checked = Date.now();
    this.namesGen++;
    this._kinds = new Map();
    this._kindBase = ++this._gen;
    this._usage = null;
    for (const f of this.open.keys()) this._dirty.add(f);
    this._changed();
  }

  async _build() {
    const t = Date.now();
    this._live = false;
    this.files = new Map();
    this.dirs = new Map();
    this._seq = new Map();
    this._routed = new Set();
    this.parsed = 0;
    await this._loadCache();
    try { await this._fill(t); } catch (e) { this._unlock(); throw e; } finally { this._cache = null; }
  }

  async _fill(t) {
    this.autoload = new Autoload(this.root);
    const d = await discover(this.root, this.autoload);
    this.bundles = d.bundles;
    this.viewDirs = d.viewDirs;
    this.twigPaths = twig.twigPaths(this.root, d.files);
    for (const f of platform.extraFiles(this, d) || []) { d.files.push(f); this.dirs.set(path.dirname(f), this._mtime(path.dirname(f))); }
    for (const dir of d.configDirs) this.dirs.set(dir, this._mtime(dir));
    // Twig extensions: the PHP files of Twig folders.
    const { configFiles } = require("./discover");
    const tdirs = [];
    const outer = d.twigDirs.slice().sort().filter((x, i, all) => !all.slice(0, i).some((p) => x.startsWith(p + path.sep)));
    for (const dir of outer) await configFiles(dir, d.files, 6, tdirs);
    d.files = [...new Set(d.files)];
    for (const x of tdirs) this.dirs.set(x, this._mtime(x));
    await this._load(d.files);
    this._rebuild();
    await this._loadRouting();
    this.checked = Date.now();
    // Documents opened while the files were read.
    for (const f of this.open.keys()) this._dirty.add(f);
    this.log("indexed " + this.files.size + " config files (" + this.parsed + " read), " + this._m.services.size + " services, "
      + this.bundles.length + " bundles, " + this.routes.size + " routes in " + (Date.now() - t) + " ms");
  }

  // Loads what the routing imports reach (controller folders, routing files
  // outside config folders), until nothing new turns up.
  async _loadRouting() {
    const { configFiles } = require("./discover");
    for (let round = 0; round < 6; round++) {
      const files = [], dirs = [];
      for (const dir of this.routeDirs.map((x) => x.dir)) {
        if (this.dirs.has(dir) || !fs.existsSync(dir)) continue;
        await configFiles(dir, files, 6, dirs);
      }
      for (const f of this.routeFiles.keys()) if (!this.files.has(f) && fs.existsSync(f)) files.push(f);
      for (const x of dirs) this.dirs.set(x, this._mtime(x));
      const fresh = files.filter((f) => !this.files.has(f) && parserFor(f));
      if (!fresh.length) return;
      await this._load(fresh);
    }
  }

  _mtime(p) { try { return fs.statSync(p).mtimeMs; } catch (e) { return -1; } }

  async _load(files) {
    const pause = pacer();
    // With a cache most files only need their time and size: asked for side by side.
    const stats = new Map();
    if (this._cache) await each(files, 32, async (f) => { stats.set(f, await fs.promises.stat(f).catch(() => null)); });
    for (const f of files) {
      const c = this._cache && this._cache.get(f), st = stats.get(f);
      if (c && st && !this.open.has(f) && c[1] === st.mtimeMs && c[2] === st.size && parserFor(f)) {
        this._set(f, { mtime: c[1], size: c[2], defs: c[3], refs: c[4], plat: c[5] });
        continue;
      }
      await this._parseFile(f);
      await pause(); // keep answering requests
    }
  }

  // Reads and parses a file into the index; a file that is gone leaves it. An open
  // document's text stands for its file. Returns whether the index changed.
  async _parseFile(file) {
    const p = parserFor(file);
    if (!p) return false;
    const open = this.open.has(file);
    const st = await readStat(file, open ? Infinity : MAX_SIZE);
    if (!st) return this._set(file, null);
    // An open document's text is not what the file holds: marked (-1), so that it is never
    // taken for the file's (the parse cache), and read again when the document closes.
    const text = this.open.has(file);
    const body = text ? this.open.get(file) : st.text;
    if (body === null || body.length > MAX_SIZE) return this._set(file, { mtime: st.mtime, size: st.size, defs: [], refs: [], plat: [] });
    return this._set(file, this._parse(p, file, body, text ? -1 : st.mtime, text ? -1 : st.size));
  }

  _parse(p, file, body, mtime, size) {
    this.parsed++;
    const r = safe(p, body, this.log, file);
    return { mtime, size, defs: r ? r.defs : [], refs: r ? r.refs : [], plat: this._plat(file, body) };
  }

  // Puts what a file holds into the index (null: takes the file out).
  _set(file, info) {
    const old = this.files.get(file);
    if (!info && !old) return false;
    if (info) {
      if (!old) { this._seq.set(file, ++this._count); this._sorted = null; }
      this.files.set(file, info);
    } else { this.files.delete(file); this._seq.delete(file); this._sorted = null; }
    this._usageDirty.add(file);
    if (this._live) this._apply(file, old, info);
    return true;
  }

  // What the platform reads from a file (see platform.indexFile).
  _plat(file, text) {
    return safe(() => platform.indexFile(this, file, text), "", this.log, file) || [];
  }

  // Definitions of a platform kind with a name: [{file, kind, name, line, character, length, ...}].
  platformDefs(kind, name) {
    const m = this._platform && this._platform.get(kind);
    return (m && m.get(name)) || [];
  }

  // A number that changes whenever the platform entries of a kind change (their names or
  // places): what a platform makes of a kind can be kept until then.
  platformGen(kind) {
    this._sync();
    return Math.max(this._kinds.get(kind) || 0, this._kindBase);
  }

  // Text of an open document replaces the file's. It is parsed when the index is next
  // read, or shortly after: a burst of changes costs one parse.
  setOpen(file, text) {
    if (/\.(twig|php)$/.test(file) || platform.usageFile(file)) this._usageDirty.add(file); // its usages are read again
    const p = parserFor(file);
    if (text === null) this.open.delete(file); else this.open.set(file, text);
    if (!p || !this.isReady) return;
    if (text === null) {
      this._dirty.delete(file);
      if (this.files.has(file)) this._parseFile(file).catch((e) => this.log(String(e)));
      return;
    }
    this._dirty.add(file);
    if (!this._timer) this._timer = setTimeout(() => { this._timer = null; this._sync(); }, 200);
    if (this._timer.unref) this._timer.unref();
  }

  // Takes in what changed since the maps were last read: the open documents, then the routes.
  _sync() {
    if (this._syncing || !this._live) return;
    if (!this._dirty.size && !this._routesDirty) return;
    this._syncing = true;
    try {
      for (const file of [...this._dirty]) {
        const text = this.open.get(file), p = parserFor(file);
        const inConfig = this.files.has(file) || this.dirs.has(path.dirname(file));
        if (text === undefined || !p || !inConfig || text.length > MAX_SIZE) continue;
        this._set(file, this._parse(p, file, text, -1, -1));
      }
      this._dirty.clear();
      if (this._routesDirty) this._routes();
    } finally { this._syncing = false; }
  }

  // Rereads changed files and new files of config dirs, at most every 3 s (force: now). It
  // runs beside the requests, which never wait for it; one pass runs at a time.
  refresh(force) {
    if (!this.isReady) return this.build();
    if (this._refreshing) {
      if (force) this._again = true;
      return this._refreshing;
    }
    if (!force && Date.now() - this.checked < 3000) return Promise.resolve();
    this.checked = Date.now();
    this._refreshing = this._refresh().finally(() => {
      this._refreshing = null;
      if (this._again) { this._again = false; return this.refresh(true); }
      return undefined;
    });
    return this._refreshing;
  }

  async _refresh() {
    const pause = pacer();
    let changed = false;
    if (this.autoload.stale()) { this.autoload = new Autoload(this.root); changed = true; }
    const moved = [];
    await each([...this.dirs], 16, async ([dir, mt]) => {
      const st = await fs.promises.stat(dir).catch(() => null);
      if ((st ? st.mtimeMs : -1) !== mt) moved.push([dir, st ? st.mtimeMs : -1]);
    });
    for (const [dir, now] of moved) {
      this.dirs.set(dir, now);
      for (const e of await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const f = path.join(dir, e.name);
        if (e.isDirectory() && !this.dirs.has(f)) {
          const found = [], sub = [];
          await discoverDir(f, found, sub);
          for (const s of sub) this.dirs.set(s, this._mtime(s));
          for (const x of found) await this._parseFile(x);
          changed = true;
        } else if (e.isFile() && !this.files.has(f) && parserFor(f)) { await this._parseFile(f); changed = true; }
      }
      await pause();
    }
    const stale = [];
    await each([...this.files], 16, async ([f, info]) => {
      if (this.open.has(f)) return;
      const st = await fs.promises.stat(f).catch(() => null);
      if (!st || st.mtimeMs !== info.mtime || st.size !== info.size) stale.push(f);
    });
    for (const f of stale) { if (await this._parseFile(f)) changed = true; await pause(); }
    // The changed files are noted one by one for the usage scan (_set).
    if (changed) { await this._loadRouting(); this.saves++; }
    return changed;
  }

  // The maps from nothing, out of every file in its order.
  _rebuild() {
    const m = this._m = emptyMaps();
    this._routed = new Set();
    for (const [file, info] of this.files) if (this._link(file, info, m, false)) this._routed.add(file);
    this._live = true;
    this.namesGen++;
    this._kinds = new Map();
    this._kindBase = ++this._gen;
    this._routes();
    this._changed();
  }

  // One file changed: its old entries leave the maps, its new ones join them at the place
  // the file has among the files.
  _apply(file, old, info) {
    const m = this._m;
    let routed = this._routed.has(file), plat = false;
    if (old) {
      this._unlink(old, m);
      plat = !!(old.plat && old.plat.length);
      this._routed.delete(file);
    }
    if (info) {
      if (this._link(file, info, m, true)) { this._routed.add(file); routed = true; }
      plat = plat || !!(info.plat && info.plat.length);
    }
    // Caches made from the platform's entries hang on this map: a new one ends them.
    if (plat) {
      m._platform = new Map(m._platform);
      const gen = ++this._gen;
      for (const x of [old, info]) for (const d of (x && x.plat) || []) this._kinds.set(d.kind, gen);
    }
    // Which files there are decides what a folder or glob import loads.
    if (routed || !old || !info) this._routesDirty = true;
    if (!old || !info || names(old) !== names(info)) this.namesGen++;
    this._changed();
  }

  _link(file, info, m, ordered) {
    const put = ordered ? (map, k, v) => this._insert(map, k, v) : (map, k, v) => { const l = map.get(k); if (l) l.push(v); else map.set(k, [v]); };
    let routed = false;
    for (const d of info.defs) {
      d.file = file;
      if (m.twig[d.type]) put(m.twig[d.type], d.id, d);
      else if (d.type === "route" || d.type === "routeImport") routed = true;
      else if (d.type === "service") {
        put(m.services, d.id, d);
        if (d.class) put(m.classes, d.class, d);
        else if (d.alias && php.isClassName(d.id)) put(m.classes, php.normalize(d.id), d); // autowiring alias
      } else if (d.type === "parameter") put(m.params, d.id, d);
      else if (d.type === "prototype") {
        m.prototypes.push(d);
        if (ordered) m.prototypes.sort((a, b) => this._seq.get(a.file) - this._seq.get(b.file));
      }
    }
    for (const d of info.plat || []) {
      d.file = file;
      if (!m._platform.has(d.kind)) m._platform.set(d.kind, new Map());
      put(m._platform.get(d.kind), d.name, d);
    }
    for (const r of info.refs) { r.file = file; put(r.type === "service" ? m.serviceRefs : m.paramRefs, r.id, r); }
    return routed;
  }

  _unlink(info, m) {
    let protos = false;
    for (const d of info.defs) {
      if (m.twig[d.type]) drop(m.twig[d.type], d.id, d);
      else if (d.type === "service") {
        drop(m.services, d.id, d);
        if (d.class) drop(m.classes, d.class, d);
        else if (d.alias && php.isClassName(d.id)) drop(m.classes, php.normalize(d.id), d);
      } else if (d.type === "parameter") drop(m.params, d.id, d);
      else if (d.type === "prototype") protos = true;
    }
    if (protos) m.prototypes = m.prototypes.filter((d) => !info.defs.includes(d));
    for (const d of info.plat || []) {
      const k = m._platform.get(d.kind);
      if (k) { drop(k, d.name, d); if (!k.size) m._platform.delete(d.kind); }
    }
    for (const r of info.refs) drop(r.type === "service" ? m.serviceRefs : m.paramRefs, r.id, r);
  }

  // Adds v to the list of k, before the entries of the files that come after its file.
  _insert(map, k, v) {
    const l = map.get(k);
    if (!l) { map.set(k, [v]); return; }
    const s = this._seq.get(v.file);
    let i = l.length;
    while (i > 0 && this._seq.get(l[i - 1].file) > s) i--;
    l.splice(i, 0, v);
  }

  _changed() { if (this.onRoutes) this.onRoutes(); }

  // The routes: only those Symfony loads, from the root routing files down their
  // imports, with the prefixes and name prefixes gathered on the way.
  _routes() {
    const m = this._m;
    this._routesDirty = false;
    const push = (map, k, v) => { const l = map.get(k); if (l) l.push(v); else map.set(k, [v]); };
    const plain = [], attr = [];
    m.routeImports = [];
    for (const file of [...this._routed].sort((a, b) => this._seq.get(a) - this._seq.get(b))) {
      for (const d of this.files.get(file).defs) {
        if (d.type === "routeImport") m.routeImports.push(d);
        else if (d.type === "route") (d.attribute ? attr : plain).push(d);
      }
    }
    this._reach();
    m.routes = new Map();
    m.routesByController = new Map();
    // One route per way its file is loaded.
    const add = (e, ctxs) => {
      for (const ctx of ctxs) push(m.routes, ctx.namePrefix + e.id, Object.assign({}, e, { id: ctx.namePrefix + e.id, prefix: ctx.prefix }));
    };
    for (const e of plain) add(e, m.routeFiles.get(e.file) || []);
    for (const e of attr) {
      let ctxs = m.routeFiles.get(e.file);
      if (!ctxs) {
        ctxs = m.routeDirs.filter((x) => e.file.startsWith(x.dir + path.sep) && (!x.glob || x.glob.some((re) => re.test(e.file))
          || x.glob.some((re) => re.test(path.dirname(e.file)))));
      }
      const uniq = new Map(ctxs.map((c) => [c.prefix + "\0" + c.namePrefix, c]));
      add(e, [...uniq.values()]);
    }
    for (const list of m.routes.values()) {
      for (const e of list) {
        e.fullPath = joinPath(e.prefix, e.path);
        if (e.controller) push(m.routesByController, e.controller.replace(/^\\/, ""), e);
      }
    }
  }

  // The root routing files of the project, as the kernel loads them.
  _routeRoots() {
    const c = path.join(this.root, "config") + path.sep, a = path.join(this.root, "app/config") + path.sep;
    return [...this.files.keys()].filter((f) => {
      if (f.startsWith(c + "routes" + path.sep)) return true;
      const rel = f.startsWith(c) ? f.slice(c.length) : f.startsWith(a) ? f.slice(a.length) : null;
      return rel !== null && /^rout(es|ing)[^/]*\.(ya?ml|xml|php)$/.test(rel);
    });
  }

  // The files whose path starts with prefix, from the sorted list of the files.
  _under(prefix) {
    if (!this._sorted) this._sorted = [...this.files.keys()].sort();
    const all = this._sorted;
    let lo = 0, hi = all.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (all[mid] < prefix) lo = mid + 1; else hi = mid; }
    let end = lo;
    while (end < all.length && all[end].startsWith(prefix)) end++;
    return all.slice(lo, end);
  }

  // Fills routeFiles (file -> [{prefix, namePrefix}], one per way it is loaded)
  // and routeDirs ([{dir, prefix, namePrefix}]).
  _reach() {
    const m = this._m;
    m.routeFiles = new Map();
    m.routeDirs = [];
    const importsOf = new Map();
    for (const i of m.routeImports) { if (!importsOf.has(i.file)) importsOf.set(i.file, []); importsOf.get(i.file).push(i); }
    const queue = [];
    const seen = new Set();
    let capped = false;
    const add = (f, ctx) => {
      const k = f + "\0" + ctx.prefix + "\0" + ctx.namePrefix;
      if (seen.has(k)) return; // also ends import cycles
      if (seen.size > MAX_REACH) { capped = true; return; }
      seen.add(k);
      if (!m.routeFiles.has(f)) m.routeFiles.set(f, []);
      m.routeFiles.get(f).push(ctx);
      queue.push([f, ctx]);
    };
    for (const f of this._routeRoots()) add(f, { prefix: "", namePrefix: "" });
    // What an import loads is the same on every way to it.
    const targets = new Map();
    const targetOf = (i) => {
      if (targets.has(i)) return targets.get(i);
      const tgt = this._importDir(i);
      let files = [];
      if (tgt && tgt.file) files = [tgt.file];
      else if (tgt && tgt.glob) {
        files = [].concat(...tgt.fixed.map((p) => this._under(p))).filter((f) => tgt.glob.some((re) => re.test(f)));
      } else if (tgt) files = this._under(tgt.dir + path.sep).filter((f) => /\.(ya?ml|xml)$/.test(f)); // a folder of routing files (resource: routes/)
      const t = { tgt, files: [...new Set(files)] };
      targets.set(i, t);
      return t;
    };
    for (let q = 0; q < queue.length; q++) {
      const [file, ctx] = queue[q];
      for (const i of importsOf.get(file) || []) {
        const next = { prefix: joinPath(ctx.prefix, i.prefix), namePrefix: ctx.namePrefix + i.namePrefix };
        for (const f of platform.loaderFiles(this, i) || []) add(f, next); // custom loader types
        const { tgt, files } = targetOf(i);
        if (!tgt) continue;
        for (const f of files) add(f, next);
        if (tgt.dir && !tgt.file) m.routeDirs.push(Object.assign(tgt.glob ? { dir: tgt.dir, glob: tgt.glob } : { dir: tgt.dir }, next));
      }
    }
    if (capped && !this._cappedLogged) {
      this._cappedLogged = true;
      this.log("routing imports reach more than " + MAX_REACH + " files and prefixes: the rest is left out");
    }
  }

  // What an import loads: {file} (a routing file or one controller) or {dir} (controllers), or null.
  _importDir(i) {
    if (!i.resource || i.resource === ".") return null;
    if (/[*?{]/.test(i.resource)) {
      // A glob: the files it matches; controllers below its fixed folder when it can match PHP or folders.
      const pats = expandBraces(i.resource).map((g) => this.resolvePath(i.file, g)).filter(Boolean);
      const glob = pats.map((g) => new RegExp("^" + g.replace(/[.+^$()|[\]\\]/g, "\\$&").replace(/\*\*\/?/g, "\u0000")
        .replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\u0000/g, ".*") + "$"));
      const fixed = this.resolvePath(i.file, i.resource.replace(/[*?{].*$/, "").replace(/[^/]*$/, ""));
      const code = !/\.(ya?ml|xml)$/.test(i.resource);
      // fixed: what every match of a pattern starts with.
      return { glob, fixed: pats.map((g) => g.replace(/[*?].*$/, "")), dir: code && fixed ? fixed.replace(/\/+$/, "") : null };
    }
    let p = this.resolvePath(i.file, i.resource);
    if (!p) return null;
    p = p.replace(/\/+$/, "");
    if (/\.(ya?ml|xml|php)$/.test(p)) return { file: p };
    return { dir: p };
  }

  route(id) { return this.routes.get(id) || []; }

  templates(name) { return twig.templateFiles(this, name); }

  // Where templates and routes are used: Twig templates, the project's src/ PHP and the indexed PHP
  // files (config and controllers): {list, of(type, id)}. The files are read on first use; after
  // that only those that changed are read again (a document's change, a save, a file's time and
  // size), or all of them when the names the index knows changed. One scan runs at a time and
  // every caller gets it.
  usages() {
    this._sync();
    if (this._usageRun) return this._usageRun;
    const u = this._usage;
    const same = !!u && u.gen === this.namesGen;
    if (same && !this._usageStale && !this._usageDirty.size) {
      // Old enough to look at the files again, behind this answer.
      if (Date.now() - u.at > 60000) { this._usageStale = true; this.usagesSoon(0); }
      return Promise.resolve(u);
    }
    const patch = same && !this._usageStale && this._usageDirty.size <= 50;
    this._usageStale = false;
    this._usageRun = (patch ? this._usagePatch(u) : this._usageScan(same ? u : null)).then((v) => { this._usage = v; return v; })
      .finally(() => { this._usageRun = null; });
    return this._usageRun;
  }

  // The usages again when something changed; for the time after an index change or a save.
  usagesSoon(ms) {
    clearTimeout(this._usageTimer);
    // Only a scan that was made is made again: the first one is the server's to start.
    this._usageTimer = setTimeout(() => { if (this.isReady && (this._usage || this._usageRun)) this.usages().catch((e) => this.log(String(e))); }, ms === undefined ? 1500 : ms);
    if (this._usageTimer.unref) this._usageTimer.unref();
  }

  // Tells the scan that any file may have changed on disk: it looks at all of them again.
  usagesStale() { this._usageStale = true; this.saves++; }

  // A file was saved (in this server or another one of the folder): it alone is read again,
  // for the index when it is a config file and for the usages when the scan covers it.
  saved(file) {
    this.saves++;
    if (!this.isReady || !file) return;
    if (parserFor(file) && !this.open.has(file) && (this.files.has(file) || this.dirs.has(path.dirname(file)))) {
      this._parseFile(file).catch((e) => this.log(String(e)));
    }
    const roots = (this.viewDirs || []).concat(path.join(this.root, "src"), (platform.usageDirs && platform.usageDirs(this)) || []);
    if (roots.some((d) => file.startsWith(d + path.sep))) { this._usageDirty.add(file); this._usageNew.add(file); }
  }

  _usageWanted(f) { return /\.(twig|php)$/.test(f) || platform.usageFile(f) || (this.files.has(f) && !!platform.usageIndexed && platform.usageIndexed(f)); }

  _usageOf(text, f) {
    const mine = safe(() => platform.usages(this, text, f), "", this.log, f) || [];
    const own = /\.(twig|php)$/.test(f) && (!f.endsWith(".php") || /\.twig['"]/.test(text)) ? twig.usages(text, f.endsWith(".twig")) : [];
    const list = own.concat(mine);
    for (const u of list) u.file = f;
    return list;
  }

  // Reads the changed files of a scan again.
  async _usagePatch(u) {
    const files = [...this._usageDirty].filter((f) => u.files.has(f) || this.open.has(f) || this.files.has(f) || this._usageNew.has(f));
    this._usageDirty.clear();
    this._usageNew.clear();
    for (const f of files) {
      if (!this._usageWanted(f)) { u.files.delete(f); continue; }
      const open = this.open.get(f);
      const st = open !== undefined ? { mtime: -1, size: -1, text: open } : await readStat(f);
      if (!st || st.text === null) u.files.delete(f);
      else u.files.set(f, { mtime: st.mtime, size: st.size, list: this._usageOf(st.text, f) });
    }
    return usageSet(u.gen, u.files);
  }

  async _usageScan(prev) {
    const t = Date.now();
    const gen = this.namesGen;
    this._usageDirty.clear();
    this._usageNew.clear();
    const found = [];
    const pause = pacer();
    for (const d of this.viewDirs || []) await configFilesAll(d, found, pause);
    await configFilesAll(path.join(this.root, "src"), found, pause);
    for (const d of (platform.usageDirs && platform.usageDirs(this)) || []) await configFilesAll(d, found, pause);
    // Controllers outside src/ (a bundle's, found through the routing) render templates too;
    // a platform may read other indexed files (usageIndexed).
    for (const f of this.files.keys()) found.push(f);
    for (const f of this.open.keys()) found.push(f);
    const wanted = [...new Set(found)].filter((f) => this._usageWanted(f));
    // Read in slices of a few ms with a pause after each: thousands of small files take
    // a third of the time this way than as as many awaited reads.
    const files = new Map();
    let read = 0;
    for (const f of wanted) {
      const open = this.open.get(f), old = prev && prev.files.get(f);
      if (open !== undefined) files.set(f, { mtime: -1, size: -1, list: this._usageOf(open, f) });
      else {
        let st = null;
        try { st = fs.statSync(f); } catch (e) { /* gone */ }
        if (st && st.size <= MAX_SIZE) {
          if (old && old.mtime === st.mtimeMs && old.size === st.size) files.set(f, old);
          else {
            let text = null;
            try { text = fs.readFileSync(f, "utf8"); } catch (e) { /* gone */ }
            if (text !== null) { read++; files.set(f, { mtime: st.mtimeMs, size: st.size, list: this._usageOf(text, f) }); }
          }
        }
      }
      await pause();
    }
    const u = usageSet(gen, files);
    if (read > 100 || Date.now() - t > 500) this.log("usage scan: " + files.size + " files (" + read + " read), " + u.list.length + " usages in " + (Date.now() - t) + " ms");
    return u;
  }

  // Routes a controller method serves: "Class::method".
  routesOf(controller) { return this.routesByController.get(controller.replace(/^\\/, "")) || []; }

  // Definitions of a service id (Symfony ids are case sensitive).
  service(id) { return this.services.get(id) || []; }
  param(id) { return this.params.get(id) || []; }

  // The class of a service, following aliases and parents.
  classOf(id, depth) {
    depth = depth || 0;
    if (depth > 10) return null;
    for (const d of this.service(id).slice().reverse()) {
      if (d.class) return d.class;
      if (d.alias) return this.classOf(d.alias, depth + 1);
      if (d.parent) { const c = this.classOf(d.parent, depth + 1); if (c) return c; }
    }
    return php.isClassName(id) ? php.normalize(id) : null;
  }

  // Whether file is excluded by a prototype's exclude patterns.
  _excluded(p, file) {
    for (const pattern of p.exclude || []) {
      for (const alt of expandBraces(pattern)) {
        const abs = this.resolvePath(p.file, alt);
        if (!abs) continue;
        const re = globRe(abs);
        if (re.test(file) || re.test(path.dirname(file)) || file.startsWith(abs.replace(/\/$/, "") + path.sep)) return true;
      }
    }
    return false;
  }

  // Config entries of a class: explicit services, then prototypes covering its file.
  classEntries(cls) {
    cls = php.normalize(cls);
    const out = (this.classes.get(cls) || []).slice();
    const file = this.autoload.file(cls);
    for (const p of this.prototypes) {
      if (!cls.startsWith(p.namespace)) continue;
      const res = p.resource.replace(/^@\w+Bundle/, (b) => (this.bundleDir(b.slice(1)) || b));
      const dir = path.resolve(path.dirname(p.file), res.replace(/[*{].*$/, ""));
      if (!file || ((file.startsWith(dir.replace(/\/$/, "") + path.sep) || file === dir) && !this._excluded(p, file))) out.push(p);
    }
    return out;
  }

  bundleDir(name) {
    const b = this.bundles.find((x) => x.name === name);
    return b ? b.dir : null;
  }

  // Resolves a resource or import path written in file.
  resolvePath(file, p) {
    const m = /^@(\w+Bundle)(\/.*)?$/.exec(p);
    if (m) { const d = this.bundleDir(m[1]); return d ? path.join(d, m[2] || "") : null; }
    return path.resolve(path.dirname(file), p);
  }
}

for (const k of MAPS) {
  Object.defineProperty(Index.prototype, k, { get() { this._sync(); return this._m[k]; }, set(v) { this._m[k] = v; }, configurable: true });
}

const emptyMaps = () => ({ services: new Map(), params: new Map(), classes: new Map(), prototypes: [], serviceRefs: new Map(),
  paramRefs: new Map(), twig: { twigFunction: new Map(), twigFilter: new Map(), twigTest: new Map() }, _platform: new Map(),
  routes: new Map(), routesByController: new Map(), routeImports: [], routeFiles: new Map(), routeDirs: [] });

const MAX_REACH = 5000;
const CACHE_VERSION = 1;

// The usages of a scan: the flat list, and of(type, id) for the uses of one name.
function usageSet(gen, files) {
  const list = [];
  for (const e of files.values()) for (const u of e.list) list.push(u);
  let by = null;
  const of = (type, id) => {
    if (!by) {
      by = new Map();
      for (const u of list) { const k = u.type + "\0" + u.id; const l = by.get(k); if (l) l.push(u); else by.set(k, [u]); }
    }
    return by.get(type + "\0" + id) || [];
  };
  return { at: Date.now(), gen, files, list, of };
}

// A route prefix joined with a path, as Symfony does: one slash between.
function joinPath(prefix, p) {
  p = p || "";
  if (!prefix) return p;
  const pre = "/" + prefix.replace(/^\/+|\/+$/g, "");
  if (!p) return pre + "/";
  return pre + (p.startsWith("/") ? p : "/" + p);
}

// "a/{b,c}/d" -> ["a/b/d", "a/c/d"]
function expandBraces(s) {
  const m = /\{([^{}]*)\}/.exec(s);
  if (!m) return [s];
  return m[1].split(",").flatMap((x) => expandBraces(s.slice(0, m.index) + x + s.slice(m.index + m[0].length)));
}

// A glob path (* within a name, ** across folders) as an anchored RegExp for a path or its prefix.
function globRe(g) {
  const src = g.replace(/[.+^$()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*");
  return new RegExp("^" + src + "(/.*)?$");
}

// Every .twig, .php and YAML file under dir, and what the platform's usage scan reads. The
// folders are listed in slices of a few ms, with a pause after each (pause: a pacer).
async function configFilesAll(dir, out, pause) {
  const todo = [[dir, 12]];
  while (todo.length) {
    const [d, depth] = todo.pop();
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { continue; }
    const subs = [];
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (depth > 0 && !/^(\.|node_modules$)/.test(e.name)) subs.push([p, depth - 1]); }
      else if (/\.(twig|php|ya?ml)$/.test(e.name) || platform.usageFile(p)) out.push(p);
    }
    for (let i = subs.length - 1; i >= 0; i--) todo.push(subs[i]); // the folders in their order
    if (pause) await pause();
  }
}

async function discoverDir(dir, files, dirs) {
  const { configFiles } = require("./discover");
  await configFiles(dir, files, 6, dirs);
}

module.exports = { Index, expandBraces, globRe };
