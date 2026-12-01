// Entry: node server.js <yaml|xml|twig|php|javascript|html|index> [root]
// html: a server for a platform's HTML templates; it answers only what platform.target finds.
// yaml, xml, twig: a language server for config files and templates.
// php: a proxy in front of Intelephense (TABHAN_SYMFONY_UPSTREAM holds its
// launch as JSON) that answers Symfony lookups and forwards everything else.
// javascript: the same proxy in front of typescript-language-server for
// module names; a server of its own when that program is not installed.
"use strict";
const cp = require("child_process");
const fs = require("fs");
const path = require("path");
const { reader, frame } = require("./rpc");
const { applyChanges, toPath } = require("./text");
const { Index } = require("./index");
const cursor = require("./cursor");
const lookup = require("./lookup");
const js = require("./js");
const platform = require("./platform");
const classes = require("./classes");
const twig = require("./twig");
const { MAX_LINE } = require("./files");

const mode = process.argv[2] || "yaml";
const out = process.stdout;
const send = (msg) => out.write(frame(msg));
const NAME = process.env.TABHAN_PLUGIN || "tabhan-symfony";
const log = (m) => process.stderr.write("[" + NAME + " " + mode + "] " + m + "\n");
const docs = new Map(); // uri -> text
const docInfo = new Map(); // uri -> {languageId, version}
let index = null;

// The storage folder: this script's. The side files below are for the plugin's commands.
const storage = path.dirname(process.argv[1] || ".");

function writeFile(name, text) {
  const file = path.join(storage, name);
  const tmp = file + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}
async function writeFileLater(name, text) {
  const file = path.join(storage, name);
  const tmp = file + "." + process.pid + ".tmp";
  await fs.promises.writeFile(tmp, text);
  await fs.promises.rename(tmp, file);
}

// A side file whose content changed since this server wrote it.
const written = new Map();
async function writeChanged(name, text) {
  if (written.get(name) === text && fs.existsSync(path.join(storage, name))) return;
  await writeFileLater(name, text);
  written.set(name, text);
}

// Several servers share the storage folder and hold the same index: one of them writes the
// side files. It holds the lease, the file "writer" with its process id, which it renews
// every 30 s; another server takes it over when that process is gone or the lease is 90 s old.
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
let leaseTimer = null;
function holdsLease() {
  const file = path.join(storage, "writer");
  let pid = 0, age = Infinity;
  try { pid = Number(fs.readFileSync(file, "utf8")); age = Date.now() - fs.statSync(file).mtimeMs; } catch (e) { /* none yet */ }
  if (pid !== process.pid && pid && age < 90000 && pidAlive(pid)) return false;
  if (pid === process.pid && age < 30000) return true;
  try { writeFile("writer", String(process.pid)); } catch (e) { return false; }
  if (!leaseTimer) {
    leaseTimer = setInterval(() => { try { holdsLease(); } catch (e) { /* next time */ } }, 30000);
    leaseTimer.unref();
    process.on("exit", () => {
      try { if (Number(fs.readFileSync(file, "utf8")) === process.pid) fs.unlinkSync(file); } catch (e) { /* gone */ }
    });
  }
  try { return Number(fs.readFileSync(file, "utf8")) === process.pid; } catch (e) { return false; }
}

// bundles.json ([[name, class file]]) and templates.json ([[template name, file]]) for the
// Go to Bundle and Go to Template commands. The template folders are listed again when the
// bundles changed and when a template is saved.
let templates = null;
async function writeLists() {
  const rel = (f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r.split(path.sep).join("/"); };
  const bundles = index.bundles;
  if (written.get("bundles") !== bundles || !fs.existsSync(path.join(storage, "bundles.json"))) {
    await writeFileLater("bundles.json", JSON.stringify(bundles.map((b) => [b.name, rel(b.file)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))));
    written.set("bundles", bundles);
  }
  if (!templates || templates.bundles !== bundles) templates = { bundles, text: JSON.stringify(await twig.list(index)) };
  await writeChanged("templates.json", templates.text);
}

// routes.json for the Go to Route command, the lists above, and the platform's files
// (afterIndex): about a second after the index changed, by the server that holds the lease.
// One run at a time; force: also without the lease, and what did not change.
let sideTimer = null, sideRun = Promise.resolve(), routesOf = null;
function writeSide(force) {
  clearTimeout(sideTimer);
  sideRun = sideRun.then(async () => {
    if (!index || !index.isReady || !force && !holdsLease()) return;
    if (force) { written.clear(); routesOf = null; templates = null; }
    try { await writeLists(); } catch (e) { log("cannot write the bundle and template lists: " + e.message); }
    try { if (platform.afterIndex) await platform.afterIndex(index, storage, !!force); } catch (e) { log("afterIndex: " + (e && e.stack || e)); }
    try {
      const routes = index.routes;
      if (routes === routesOf && fs.existsSync(path.join(storage, "routes.json"))) return;
      const list = [];
      for (const defs of routes.values()) {
        for (const d of defs) {
          list.push({ name: d.id, path: d.fullPath || d.path || "", methods: d.methods || [], controller: d.controller || "",
            file: path.relative(index.root, d.file), line: d.line });
        }
      }
      list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      await writeChanged("routes.json", JSON.stringify(list));
      routesOf = routes;
    } catch (e) { log("cannot write routes.json: " + e.message); }
  });
  return sideRun;
}
function writeRoutes() {
  clearTimeout(sideTimer);
  sideTimer = setTimeout(writeSide, 1000);
}

// Reading thousands of files leaves twice the index in garbage that the next growth of the heap
// would collect at some time: collected now, in a pause between requests (node --expose-gc).
function tidy() {
  if (typeof global.gc !== "function") return;
  setTimeout(() => { try { global.gc(); } catch (e) { /* not this time */ } }, 300).unref();
}

// The parse cache is written by the server that built the folder's first index (the others
// wait for it), and by the one with the lease when files had changed since it was written.
function saveCache() {
  if (!index.cacheFile || !index.parsed) { index._unlock(); return undefined; } // nothing to write: the others need not wait
  if (!index._lock && !holdsLease()) return undefined;
  try {
    for (const f of fs.readdirSync(storage)) {
      if (/^index-\w+\.json$/.test(f) && path.join(storage, f) !== index.cacheFile) fs.unlinkSync(path.join(storage, f)); // an older version's
    }
  } catch (e) { /* next time */ }
  return index.saveCache().catch((e) => log(String(e)));
}

// classes.json for class pickers: after a build, and when a PHP file is saved that is not in
// the list this server made (a new or renamed file; a save of a listed file changes nothing).
let classesTimer = null, classesRun = Promise.resolve();
function writeClasses(since) {
  // One listing at a time in this server (the lock is for the other servers).
  classesRun = classesRun.then(() => classes.write(index, storage, since)).catch((e) => log("cannot write classes.json: " + e.message));
  return classesRun;
}
function classesSoon(file) {
  if (classes.listed(index, file)) return; // in the list this server made: nothing new
  clearTimeout(classesTimer);
  classesTimer = setTimeout(() => index.build().then(() => writeClasses(Date.now())).catch(() => {}), 2000);
}

// A save in one server is news for the others, which hold the same index: the file
// "changed" in the storage folder names the saved file, and every server reads that file
// again (and looks at the times of the config files, behind the requests). What changed
// outside the editor is found by that look, and by the usage scan once a minute.
function saved(file) {
  index.saved(file);
  index.refresh(true).catch((e) => log(String(e)));
  index.usagesSoon(300); // read again before the next request for them
  if (file && file.endsWith(".twig")) { templates = null; writeRoutes(); } // a new template joins templates.json
  if (mode === "php" && file) classesSoon(file);
}
let savedCount = 0;
function tellSaved(file) {
  // The count makes every save new text: the same file is saved again and again.
  try { writeFile("changed", process.pid + " " + (++savedCount) + " " + (file || "")); } catch (e) { /* the others find out later */ }
}
let changedSeen = "";
function checkChanged() {
  let text = "";
  try { text = fs.readFileSync(path.join(storage, "changed"), "utf8"); } catch (e) { return; }
  if (text === changedSeen) return;
  changedSeen = text;
  const at = text.indexOf(" "), at2 = text.indexOf(" ", at + 1);
  if (!index || at < 0 || at2 < 0 || Number(text.slice(0, at)) === process.pid) return;
  const file = text.slice(at2 + 1);
  index.saved(file);
  index.refresh(true).catch((e) => log(String(e)));
  index.usagesSoon(300);
  if (file.endsWith(".twig")) { templates = null; writeRoutes(); }
}

// The Rebuild Index command writes a new token to the "reindex" file of the
// storage folder (a plugin command cannot send a server a message). Every
// server answers with the token in reindex.ack and builds its index from nothing,
// answering from the old one meanwhile; the one that holds the lease then writes
// the side files and the token to reindex.done.
let reindexSeen = null, reindexing = Promise.resolve();
function readToken() { try { return fs.readFileSync(path.join(storage, "reindex"), "utf8").trim(); } catch (e) { return ""; } }
function checkReindex() {
  const token = readToken();
  if (!token || token === reindexSeen) return;
  reindexSeen = token;
  try { writeFile("reindex.ack", token); } catch (e) { log(e.message); }
  reindexing = reindexing.then(() => rebuild(token));
}
async function rebuild(token) {
  const t = Date.now();
  let failed = "";
  try {
    log("rebuilding the index");
    await index.rebuildAll();
  } catch (e) { failed = String(e && e.message || e); log("rebuild failed: " + (e && e.stack || e)); }
  if (holdsLease()) {
    saveCache();
    try {
      await writeSide(true);
      await writeClasses(t);
    } catch (e) { failed = failed || String(e && e.message || e); log("rebuild failed: " + (e && e.stack || e)); }
    // Also after a failure, as "<token> fail <message>": the command waits for this.
    try { writeFile("reindex.done", failed ? token + " fail " + failed.split("\n")[0] : token); } catch (e) { log(e.message); }
  }
  // Then the usages of the new index, before the first request for them, and what the old index leaves.
  index.usages().then(tidy, (e) => log(String(e)));
}
function watchStorage() {
  reindexSeen = readToken(); // a token from before this server started is not for it
  try { changedSeen = fs.readFileSync(path.join(storage, "changed"), "utf8"); } catch (e) { /* none */ }
  let timer = null;
  const check = () => { checkReindex(); checkChanged(); };
  const soon = () => { clearTimeout(timer); timer = setTimeout(check, 100); };
  // The folder, not the file: editors replace the file. Polling covers file systems without events.
  try { fs.watch(storage, (ev, name) => { if (!name || String(name) === "reindex" || String(name) === "changed") soon(); }).on("error", () => {}); } catch (e) { /* polling only */ }
  setInterval(check, 2000).unref();
}

function startIndex(rootUri, rootPath) {
  const root = rootPath || toPath(rootUri || "") || process.cwd();
  if (index) return undefined;
  const t = Date.now();
  index = new Index(root, log);
  index.onRoutes = writeRoutes;
  // The parse cache belongs to this version of the server (its script's name has the hash).
  const version = /^server-(\w+)\.js$/.exec(path.basename(process.argv[1] || ""));
  if (version) index.cacheFile = path.join(storage, "index-" + version[1] + ".json");
  watchStorage();
  return index.build().then(() => {
    const saving = saveCache();
    writeRoutes();
    if (mode === "index") return Promise.all([writeClasses(t), saving]);
    // A second later the usages, before the first request for them (which would wait for the
    // scan); then what the reading left is given back, and the class list is made, which
    // only a picker waits for.
    setTimeout(() => index.usages().then(tidy, (e) => log(String(e))).then(() => writeClasses(t)), 1000).unref();
    return saving;
  }, (e) => log("index failed: " + (e && e.stack || e)));
}

// html has no targets of its own: a platform may read its templates (platform.target).
const targetOf = { yaml: cursor.yamlTarget, xml: cursor.xmlTarget, php: cursor.phpTarget, twig: cursor.twigTarget,
  javascript: js.target, html: () => null }[mode];
const proxied = mode === "php" || mode === "javascript" && !!process.env.TABHAN_SYMFONY_UPSTREAM;

// How long a request waits for an index that is still building before it is answered
// without it (the proxies: with the upstream server's answer alone). A start from the parse
// cache takes under a second on a large project, so an own server's first request is
// answered with the index; a proxy holds the upstream's answer back for less.
const INDEX_WAIT = { own: 1200, proxy: 700 };
function lineLength(text, line) {
  let a = 0;
  for (let i = 0; i < line && a >= 0; i++) a = text.indexOf("\n", a) + 1 || -1;
  if (a < 0) return 0;
  const b = text.indexOf("\n", a);
  return (b < 0 ? text.length : b) - a;
}
const delay = (ms, v) => new Promise((r) => { const t = setTimeout(() => r(v), ms); if (t.unref) t.unref(); });

// The target under the cursor: {t, file}. Requests never wait for the files to be looked
// at again (refresh): that runs behind the answer. While the index builds, a request waits
// for it INDEX_WAIT at the most and is then answered without it. A proxy does not wait at all
// where the text shows that the place is none of ours (no target, and no string that the
// index could know), so that the upstream server's answer is not held back.
async function target(params) {
  const text = docs.get(params.textDocument.uri);
  if (text === undefined || !index) return { t: null };
  const file = toPath(params.textDocument.uri);
  // A longer line is minified code or data: nothing of ours is looked for in it.
  if (lineLength(text, params.position.line) > MAX_LINE) return { t: null };
  const find = () => {
    let t = targetOf(text, params.position);
    try { t = platform.target(mode, text, params.position, file, index, t) || t; } catch (e) { log(String(e && e.stack || e)); }
    return t || (mode === "twig" ? twig.fileTarget(params.position, file) : null);
  };
  if (!index.isReady) {
    if (proxied && !find() && !js.stringAt(text, params.position)) return { t: null };
    await Promise.race([index.build().catch(() => {}), delay(proxied ? INDEX_WAIT.proxy : INDEX_WAIT.own)]);
    if (!index.isReady) return { t: null };
  }
  const t = find();
  index.refresh().catch((e) => log(String(e)));
  return { t, file };
}

function trackDocument(m) {
  const p = m.params || {};
  const td = p.textDocument || {};
  if (m.method === "textDocument/didOpen") { docs.set(td.uri, td.text); docInfo.set(td.uri, { languageId: td.languageId, version: td.version }); }
  else if (m.method === "textDocument/didChange" && docs.has(td.uri)) docs.set(td.uri, applyChanges(docs.get(td.uri), p.contentChanges));
  else if (m.method === "textDocument/didClose") { docs.delete(td.uri); docInfo.delete(td.uri); }
  else return;
  if (docInfo.has(td.uri) && td.version !== undefined) docInfo.get(td.uri).version = td.version;
  if (mode !== "php" && mode !== "javascript" && index) {
    const f = toPath(td.uri);
    if (f) index.setOpen(f, docs.has(td.uri) ? docs.get(td.uri) : null);
  }
}

// ---- yaml / xml / twig, javascript on its own: own server ----
async function handle(m) {
  switch (m.method) {
    case "initialize":
      startIndex(m.params.rootUri, process.argv[3] || m.params.rootPath);
      return { capabilities: { textDocumentSync: { openClose: true, change: 1, save: { includeText: false } },
        definitionProvider: true, hoverProvider: true, referencesProvider: true },
      serverInfo: { name: NAME + "-" + mode } };
    case "shutdown": return null;
    case "textDocument/definition": {
      const { t, file } = await target(m.params);
      return lookup.definitionsOf(index, t, file);
    }
    case "textDocument/references": {
      const { t } = await target(m.params);
      if (t && t.kind === "route") return lookup.definitions(index, t).concat(await lookup.usageRefs(index, t));
      return lookup.referencesOf(index, t);
    }
    case "textDocument/hover": {
      const { t, file } = await target(m.params);
      const v = await lookup.hover(index, t, file);
      return v ? { contents: { kind: "markdown", value: v } } : null;
    }
    default: throw Object.assign(new Error("unhandled " + m.method), { code: -32601 });
  }
}

const key = (id) => JSON.stringify(id);
const CANCELLED = -32800; // LSP RequestCancelled

function serve() {
  if (mode === "javascript") log("typescript-language-server not found: module names only (npm install -g typescript-language-server typescript@5)");
  const cancels = new Map(); // request id -> ends the request as cancelled
  process.stdout.on("error", () => process.exit(0)); // the editor is gone
  reader(process.stdin, (m) => {
    if (!m) return;
    if (m.method === "exit") process.exit(0);
    if (m.method === "$/cancelRequest") {
      const c = cancels.get(key((m.params || {}).id));
      if (c) c();
      return;
    }
    if (m.method && m.id === undefined) {
      try { trackDocument(m); } catch (e) { log(String(e && e.stack || e)); }
      if (m.method === "textDocument/didSave" && index) {
        const file = toPath(((m.params || {}).textDocument || {}).uri || "");
        saved(file);
        tellSaved(file);
      }
      return;
    }
    if (!m.method) return;
    // A cancelled request is answered at once; long work behind it (a usage scan) goes on for the next one.
    const k = key(m.id);
    const cancelled = new Promise((res, rej) => cancels.set(k, () => rej(Object.assign(new Error("cancelled"), { code: CANCELLED }))));
    Promise.race([handle(m), cancelled]).then((result) => send({ id: m.id, result: result === undefined ? null : result }),
      (e) => send({ id: m.id, error: { code: e.code || -32603, message: String(e.message || e) } })).then(() => cancels.delete(k));
  });
}

// ---- php, javascript: proxy ----
// Every message goes on to the upstream server at once, in the order it came. For
// definition, hover and references our own answer is worked out beside it and joined with
// the upstream's when that arrives. Nothing waits behind the index or another request.
const UP_WAIT = 2500; // with an answer of ours, how long the upstream's is waited for
const OURS_WAIT = 3000; // how long ours may take once the upstream has answered
const OURS = new Set(["textDocument/definition", "textDocument/hover", "textDocument/references"]);

// Our part of an answer: null, or how it joins the upstream's response r (join) and whether
// it stands without it (alone).
async function ours(m) {
  const { t, file } = await target(m.params);
  if (!t) return null;
  if (m.method === "textDocument/definition") {
    const locs = await lookup.definitionsOf(index, t, file);
    if (!locs.length) return null;
    if (t.kind === "jsImport" || t.kind === "jsModule" && !lookup.jsModule(index, t, file).own) {
      // Node's rules are the upstream server's too: its answer wins, ours is for when it has none.
      // For a name a module gave, none also means it stopped at the import in this file.
      return { result: locs, join: (r) => {
        const got = r.error || !r.result ? [] : [].concat(r.result);
        const stuck = (l) => t.kind === "jsImport" && (l.uri || l.targetUri) === m.params.textDocument.uri
          && ((l.targetSelectionRange || l.range).start.line >= t.line && (l.targetSelectionRange || l.range).start.line <= t.endLine);
        return got.length && !got.every(stuck) ? r : { id: m.id, result: locs };
      } };
    }
    return { result: locs, alone: true }; // ours is the answer
  }
  if (t.kind === "maybeService" && !index.service(t.id).length && !index.param(t.id).length && !index.route(t.id).length) return null;
  if (m.method === "textDocument/hover") {
    const v = await lookup.hover(index, t, file);
    if (!v) return null;
    const mine = { contents: { kind: "markdown", value: v } };
    return { result: mine, join: (r) => {
      const res = r.result;
      if (r.error || !res) return { id: m.id, result: mine };
      const fence = (x) => (typeof x === "string" ? x : x && x.language ? "```" + x.language + "\n" + x.value + "\n```" : (x && x.value) || "");
      const c = res.contents;
      const prev = Array.isArray(c) ? c.map(fence).join("\n\n") : fence(c);
      if (!prev) return { id: m.id, result: Object.assign({}, res, mine) };
      return { id: m.id, result: Object.assign({}, res, { contents: { kind: "markdown", value: prev + "\n\n---\n\n" + v } }) };
    } };
  }
  const extra = t.kind === "route" ? await lookup.usageRefs(index, t) : await lookup.referencesOf(index, t);
  if (!extra.length) return null;
  return { result: extra, join: (r) => ({ id: m.id, result: (r.error || !r.result ? [] : [].concat(r.result)).concat(extra) }) };
}

function proxy() {
  let up;
  try { up = JSON.parse(process.env.TABHAN_SYMFONY_UPSTREAM || "null"); } catch (e) { up = null; }
  if (!up || !up.command) { log("no upstream server given"); process.exit(2); }
  const pending = new Map(); // request id (as JSON) -> {id, raw response handling}
  let child = null, running = false, restarted = 0, closing = false;
  let initRaw = null, initId, initializedRaw = null, swallow = null;
  process.stdout.on("error", () => process.exit(0)); // the editor is gone

  const toUp = (raw) => {
    if (!running) return;
    try { child.stdin.write(raw); } catch (e) { log("cannot write to " + up.command + ": " + e.message); }
  };
  const gone = () => ({ code: -32603, message: path.basename(up.command) + " is not running" });

  // Sends the client the answer of a request once; what comes for it later is dropped.
  function answer(p, msg, raw) {
    if (p.done) return;
    p.done = true;
    clearTimeout(p.timer);
    if (p.replied) pending.delete(p.key); // the upstream has answered too: nothing more comes
    if (raw) out.write(raw); else send(msg);
  }
  // The upstream's response r is here (or never comes): join ours with it.
  async function finish(p, r, raw) {
    p.replied = true;
    if (p.done) { pending.delete(p.key); return; }
    const plan = p.ours ? await Promise.race([p.ours, delay(Math.max(0, p.at + OURS_WAIT - Date.now()), null)]) : null;
    pending.delete(p.key);
    if (!plan) return answer(p, r, raw);
    let msg;
    try { msg = plan.alone ? { id: p.id, result: plan.result } : plan.join(r); } catch (e) { log(String(e && e.stack || e)); return answer(p, r, raw); }
    return answer(p, msg, msg === r ? raw : null);
  }

  function start() {
    // On Windows an npm program is a .cmd file, which only a shell starts (the quotes keep a path with spaces whole).
    const bat = process.platform === "win32" && /\.(cmd|bat)$/i.test(up.command);
    child = cp.spawn(bat ? '"' + up.command + '"' : up.command, up.args || [], { env: Object.assign({}, process.env, up.env || {}), stdio: ["pipe", "pipe", "inherit"], shell: bat });
    running = true;
    const me = child;
    child.on("error", (e) => {
      log("cannot start " + up.command + ": " + e.message);
      if (!restarted) process.exit(127);
      if (child === me) stopped(null);
    });
    child.on("exit", (code) => { if (child === me) stopped(code); });
    child.stdin.on("error", (e) => log("cannot write to " + up.command + ": " + e.message)); // it is gone: its exit follows
    reader(child.stdout, (m, raw) => {
      if (child !== me) return;
      if (m && m.id !== undefined && !m.method) {
        const k = key(m.id);
        if (swallow === k) { swallow = null; return; } // the answer to the initialize sent again
        const p = pending.get(k);
        if (p) { finish(p, m, raw).catch((e) => log(String(e && e.stack || e))); return; }
      }
      out.write(raw);
    });
  }

  // The upstream server ended. Open requests get our answer or an error; it is started
  // again once (again after ten minutes of running), with the documents that are open.
  function stopped(code) {
    if (!running) return;
    running = false;
    if (closing) process.exit(code === null ? 1 : code);
    for (const p of [...pending.values()]) finish(p, { id: p.id, error: gone() }).catch((e) => log(String(e)));
    if (restarted && Date.now() - restarted < 600000) {
      log(up.command + " ended again (" + (code === null ? "killed" : "code " + code) + "): only " + NAME + "'s own answers from here on; restart the editor's language server to get it back");
      return;
    }
    log(up.command + " ended (" + (code === null ? "killed" : "code " + code) + "): starting it again");
    restarted = Date.now();
    start();
    if (!initRaw) return;
    swallow = key(initId);
    toUp(initRaw);
    if (initializedRaw) toUp(initializedRaw);
    for (const [uri, text] of docs) {
      const d = docInfo.get(uri) || {};
      toUp(frame({ method: "textDocument/didOpen", params: { textDocument: { uri, languageId: d.languageId || mode, version: d.version || 1, text } } }));
    }
  }

  start();
  reader(process.stdin, (m, raw) => {
    try { fromClient(m, raw); } catch (e) { log(String(e && e.stack || e)); }
  });
  function fromClient(m, raw) {
    if (!m) return toUp(raw);
    if (m.method === "initialize") { initRaw = raw; initId = m.id; startIndex(m.params.rootUri, process.argv[3] || m.params.rootPath); }
    if (m.method === "initialized") initializedRaw = raw;
    if (m.method === "shutdown" || m.method === "exit") closing = true;
    if (m.method && m.id === undefined) {
      try { trackDocument(m); } catch (e) { log(String(e && e.stack || e)); }
      if (m.method === "textDocument/didSave" && index) {
        const file = toPath(((m.params || {}).textDocument || {}).uri || "");
        saved(file);
        tellSaved(file);
      }
      if (m.method === "$/cancelRequest") {
        // Answered here at once, with ours when there is one; the upstream's answer is dropped.
        const p = pending.get(key((m.params || {}).id));
        if (p && !p.done) {
          Promise.race([p.ours || null, delay(0, null)]).then((plan) => answer(p, plan && plan.result !== undefined
            ? { id: p.id, result: plan.result } : { id: p.id, error: { code: CANCELLED, message: "cancelled" } }));
        }
      }
      if (m.method === "exit" && !running) process.exit(0);
      return toUp(raw);
    }
    if (m.id === undefined || !m.method) return toUp(raw); // a response to the upstream's request
    const p = { key: key(m.id), id: m.id, at: Date.now(), ours: null, done: false, replied: false, timer: null };
    pending.set(p.key, p);
    if (OURS.has(m.method)) {
      p.ours = ours(m).catch((e) => { log(String(e && e.stack || e)); return null; });
      // Ours that stands alone is the answer as soon as it is there; any other of ours
      // answers when the upstream takes too long. Without ours the upstream has the time
      // the editor gives it.
      p.ours.then((plan) => {
        if (!plan || p.done) return;
        if (plan.alone) return answer(p, { id: p.id, result: plan.result });
        p.timer = setTimeout(() => answer(p, { id: p.id, result: plan.result }), Math.max(0, p.at + UP_WAIT - Date.now()));
        return undefined;
      });
    }
    if (!running) {
      // Without the upstream: ours or nothing for our three requests, an error for the rest.
      const none = m.method === "shutdown" || OURS.has(m.method);
      finish(p, none ? { id: m.id, result: null } : { id: m.id, error: gone() }).catch((e) => log(String(e)));
      return undefined;
    }
    if (pending.size > 500) for (const [k, q] of pending) if (q.done && Date.now() - q.at > 60000) pending.delete(k); // never answered by the upstream
    return toUp(raw);
  }
  process.stdin.on("end", () => { closing = true; if (running) child.stdin.end(); else process.exit(0); });
}

// index: builds the index once, writes the side files and ends (no server). The
// plugin runs it when a command needs those files and no server is running.
function once() {
  const token = process.argv[4];
  startIndex(null, process.argv[3]).then(() => writeSide(true)).then(() => {
    if (token) { writeFile("reindex.ack", token); writeFile("reindex.done", token); }
    process.exit(0);
  }, (e) => { log(String(e && e.stack || e)); process.exit(1); });
}

if (mode === "index") once(); else if (proxied) proxy(); else serve();
