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

const MAX_SIZE = 2 * 1024 * 1024; // larger config files are not service files worth parsing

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

class Index {
  constructor(root, log) {
    this.root = root;
    this.log = log || (() => {});
    this.files = new Map(); // file -> {mtime, size, defs, refs}
    this.open = new Map(); // file -> text of documents open in this server
    this.dirs = new Map(); // config dir -> mtime
    this.ready = null;
    this.checked = 0;
    this.autoload = null;
    this.bundles = [];
  }

  build() {
    if (!this.ready) this.ready = this._build();
    return this.ready;
  }

  // Builds everything again from nothing: bundles, config folders and files.
  rebuildAll() {
    const prev = this.ready || Promise.resolve();
    this.ready = prev.catch(() => {}).then(() => {
      this.files = new Map();
      this.dirs = new Map();
      this._usages = null;
      return this._build();
    });
    return this.ready;
  }

  async _build() {
    const t = Date.now();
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
    this.log("indexed " + this.files.size + " config files, " + this.services.size + " services, " + this.bundles.length
      + " bundles, " + this.routes.size + " routes in " + (Date.now() - t) + " ms");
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
      this._rebuild();
    }
  }

  _mtime(p) { try { return fs.statSync(p).mtimeMs; } catch (e) { return -1; } }

  async _load(files) {
    let n = 0;
    for (const f of files) {
      await this._parseFile(f);
      if (++n % 200 === 0) await new Promise((r) => setImmediate(r)); // keep answering requests
    }
  }

  async _parseFile(file) {
    const p = parserFor(file);
    if (!p) return;
    let st, text;
    try { st = await fs.promises.stat(file); text = await fs.promises.readFile(file, "utf8"); } catch (e) { this.files.delete(file); return; }
    if (st.size > MAX_SIZE && !this.open.has(file)) { this.files.set(file, { mtime: st.mtimeMs, size: st.size, defs: [], refs: [], plat: [] }); return; }
    const body = this.open.has(file) ? this.open.get(file) : text;
    const r = safe(p, body, this.log, file);
    this.files.set(file, { mtime: st.mtimeMs, size: st.size, defs: r ? r.defs : [], refs: r ? r.refs : [], plat: this._plat(file, body) });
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

  // Text of an open document replaces the file's.
  setOpen(file, text) {
    if (/\.(twig|php)$/.test(file) || platform.usageFile(file)) this._usages = null; // read the template and PHP usages again
    const p = parserFor(file);
    if (text === null) this.open.delete(file); else this.open.set(file, text);
    if (!p || !this.ready) return;
    if (text === null) {
      this.files.delete(file);
      this._parseFile(file).then(() => this._rebuild(), (e) => this.log(String(e)));
      return;
    }
    const inConfig = this.files.has(file) || this.dirs.has(path.dirname(file));
    if (!inConfig || text.length > MAX_SIZE) return;
    const r = safe(p, text, this.log, file);
    this.files.set(file, { mtime: -1, size: -1, defs: r ? r.defs : [], refs: r ? r.refs : [], plat: this._plat(file, text) });
    this._rebuild();
  }

  // Rereads changed files and new files of config dirs, at most every 3 s.
  async refresh(force) {
    await this.build();
    if (!force && Date.now() - this.checked < 3000) return;
    this.checked = Date.now();
    let changed = false;
    if (this.autoload.stale()) { this.autoload = new Autoload(this.root); changed = true; }
    for (const [dir, mt] of this.dirs) {
      const now = this._mtime(dir);
      if (now === mt) continue;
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
    }
    for (const [f, info] of this.files) {
      if (this.open.has(f)) continue;
      const st = await fs.promises.stat(f).catch(() => null);
      if (!st) { this.files.delete(f); changed = true; } else if (st.mtimeMs !== info.mtime || st.size !== info.size) {
        await this._parseFile(f); changed = true;
      }
    }
    if (changed) { this._rebuild(); await this._loadRouting(); }
  }

  _rebuild() {
    this.services = new Map();
    this.params = new Map();
    this.classes = new Map();
    this.prototypes = [];
    this.serviceRefs = new Map();
    this.paramRefs = new Map();
    this.routes = new Map();
    this.routesByController = new Map();
    this.routeImports = [];
    this.twig = { twigFunction: new Map(), twigFilter: new Map(), twigTest: new Map() };
    this._platform = new Map(); // kind -> name -> [def]
    const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
    const attr = [];
    for (const [file, info] of this.files) {
      for (const d of info.defs) {
        const e = Object.assign({ file }, d);
        if (this.twig[d.type]) push(this.twig[d.type], d.id, e);
        else if (d.type === "route") {
          if (d.attribute) attr.push(e); else push(this.routes, d.id, e);
        } else if (d.type === "routeImport") this.routeImports.push(e);
        else if (d.type === "service") {
          push(this.services, d.id, e);
          if (d.class) push(this.classes, d.class, e);
          else if (d.alias && php.isClassName(d.id)) push(this.classes, php.normalize(d.id), e); // autowiring alias
        } else if (d.type === "parameter") push(this.params, d.id, e);
        else if (d.type === "prototype") this.prototypes.push(e);
      }
      for (const d of info.plat || []) {
        if (!this._platform.has(d.kind)) this._platform.set(d.kind, new Map());
        push(this._platform.get(d.kind), d.name, Object.assign({ file }, d));
      }
      for (const r of info.refs) push(r.type === "service" ? this.serviceRefs : this.paramRefs, r.id, Object.assign({ file }, r));
    }
    // Only routes Symfony loads: from the root routing files down their imports,
    // with the prefixes and name prefixes gathered on the way.
    this._reach();
    const plain = this.routes;
    this.routes = new Map();
    // One route per way its file is loaded.
    const each = (e, ctxs) => {
      for (const ctx of ctxs) push(this.routes, ctx.namePrefix + e.id, Object.assign({}, e, { id: ctx.namePrefix + e.id, prefix: ctx.prefix }));
    };
    for (const e of [...plain.values()].flat()) each(e, this.routeFiles.get(e.file) || []);
    for (const e of attr) {
      let ctxs = this.routeFiles.get(e.file);
      if (!ctxs) {
        ctxs = this.routeDirs.filter((x) => e.file.startsWith(x.dir + path.sep) && (!x.glob || x.glob.some((re) => re.test(e.file))
          || x.glob.some((re) => re.test(path.dirname(e.file)))));
      }
      const uniq = new Map(ctxs.map((c) => [c.prefix + "\0" + c.namePrefix, c]));
      each(e, [...uniq.values()]);
    }
    for (const list of this.routes.values()) {
      for (const e of list) {
        e.fullPath = joinPath(e.prefix, e.path);
        if (e.controller) push(this.routesByController, e.controller.replace(/^\\/, ""), e);
      }
    }
    if (this.onRoutes) this.onRoutes();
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

  // Fills routeFiles (file -> [{prefix, namePrefix}], one per way it is loaded)
  // and routeDirs ([{dir, prefix, namePrefix}]).
  _reach() {
    this.routeFiles = new Map();
    this.routeDirs = [];
    const importsOf = new Map();
    for (const i of this.routeImports) { if (!importsOf.has(i.file)) importsOf.set(i.file, []); importsOf.get(i.file).push(i); }
    const queue = [];
    const seen = new Set();
    const add = (f, ctx) => {
      const k = f + "\0" + ctx.prefix + "\0" + ctx.namePrefix;
      if (seen.has(k) || seen.size > 5000) return; // also ends import cycles
      seen.add(k);
      if (!this.routeFiles.has(f)) this.routeFiles.set(f, []);
      this.routeFiles.get(f).push(ctx);
      queue.push([f, ctx]);
    };
    for (const f of this._routeRoots()) add(f, { prefix: "", namePrefix: "" });
    while (queue.length) {
      const [file, ctx] = queue.shift();
      for (const i of importsOf.get(file) || []) {
        const next = { prefix: joinPath(ctx.prefix, i.prefix), namePrefix: ctx.namePrefix + i.namePrefix };
        for (const f of platform.loaderFiles(this, i) || []) add(f, next); // custom loader types
        const tgt = this._importDir(i);
        if (!tgt) continue;
        if (tgt.file) add(tgt.file, next);
        else if (tgt.glob) {
          for (const f of this.files.keys()) if (tgt.glob.some((re) => re.test(f))) add(f, next);
          if (tgt.dir) this.routeDirs.push(Object.assign({ dir: tgt.dir, glob: tgt.glob }, next));
        } else {
          this.routeDirs.push(Object.assign({ dir: tgt.dir }, next));
          // A folder of routing files (resource: routes/).
          for (const f of this.files.keys()) if (f.startsWith(tgt.dir + path.sep) && /\.(ya?ml|xml)$/.test(f)) add(f, next);
        }
      }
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
      return { glob, dir: code && fixed ? fixed.replace(/\/+$/, "") : null };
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
  // files (config and controllers), read on first use.
  async usages() {
    if (this._usages && Date.now() - this._usages.at < 10000) return this._usages;
    const { configFiles } = require("./discover");
    const files = [];
    for (const d of this.viewDirs || []) await configFilesAll(d, files);
    await configFilesAll(path.join(this.root, "src"), files);
    for (const d of (platform.usageDirs && platform.usageDirs(this)) || []) await configFilesAll(d, files);
    // Controllers outside src/ (a bundle's, found through the routing) render templates too.
    for (const f of this.files.keys()) if (f.endsWith(".php")) files.push(f);
    const list = [];
    let n = 0;
    for (const f of new Set(files)) {
      if (!/\.(twig|php)$/.test(f) && !platform.usageFile(f)) continue;
      const text = this.open.get(f) || await fs.promises.readFile(f, "utf8").catch(() => "");
      const mine = safe(() => platform.usages(this, text, f), "", this.log, f) || [];
      const own = /\.(twig|php)$/.test(f) && (!f.endsWith(".php") || /\.twig['"]/.test(text)) ? twig.usages(text, f.endsWith(".twig")) : [];
      for (const u of own.concat(mine)) list.push(Object.assign({ file: f }, u));
      if (++n % 200 === 0) await new Promise((r) => setImmediate(r));
    }
    void configFiles;
    this._usages = { at: Date.now(), list };
    return this._usages;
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

// Every .twig, .php and YAML file under dir, and what the platform's usage scan reads.
async function configFilesAll(dir, out, depth) {
  depth = depth === undefined ? 12 : depth;
  if (depth < 0) return;
  let ents;
  try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && !/^(\.|node_modules$)/.test(e.name)) await configFilesAll(p, out, depth - 1);
    else if (/\.(twig|php|ya?ml)$/.test(e.name) || platform.usageFile(p)) out.push(p);
  }
}

async function discoverDir(dir, files, dirs) {
  const { configFiles } = require("./discover");
  await configFiles(dir, files, 6, dirs);
}

module.exports = { Index, expandBraces, globRe };
