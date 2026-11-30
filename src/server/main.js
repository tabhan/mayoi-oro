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

const mode = process.argv[2] || "yaml";
const out = process.stdout;
const send = (msg) => out.write(frame(msg));
const NAME = process.env.TABHAN_PLUGIN || "tabhan-symfony";
const log = (m) => process.stderr.write("[" + NAME + " " + mode + "] " + m + "\n");
const docs = new Map(); // uri -> text
let index = null;

// The storage folder: this script's. The side files below are for the plugin's commands.
const storage = path.dirname(process.argv[1] || ".");

function writeFile(name, text) {
  const file = path.join(storage, name);
  const tmp = file + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

// A side file whose content changed since this server wrote it.
const written = new Map();
function writeChanged(name, text) {
  if (written.get(name) === text && fs.existsSync(path.join(storage, name))) return;
  written.set(name, text);
  writeFile(name, text);
}

// bundles.json ([[name, class file]]) and templates.json ([[template name, file]]) for the
// Go to Bundle and Go to Template commands. The template folders are listed again at most
// every 30 s, and when a template is saved.
let templates = null;
function writeLists() {
  const rel = (f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r.split(path.sep).join("/"); };
  writeChanged("bundles.json", JSON.stringify(index.bundles.map((b) => [b.name, rel(b.file)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))));
  if (!templates || templates.bundles !== index.bundles || Date.now() - templates.at > 30000) {
    templates = { at: Date.now(), bundles: index.bundles, text: JSON.stringify(twig.list(index)) };
  }
  writeChanged("templates.json", templates.text);
}

// routes.json for the Go to Route command, the lists above, and the platform's files (afterIndex).
let sideTimer = null, routesText = "";
function writeSide() {
  clearTimeout(sideTimer);
  try { writeLists(); } catch (e) { log("cannot write the bundle and template lists: " + e.message); }
  try {
    const list = [];
    for (const defs of index.routes.values()) {
      for (const d of defs) {
        list.push({ name: d.id, path: d.fullPath || d.path || "", methods: d.methods || [], controller: d.controller || "",
          file: path.relative(index.root, d.file), line: d.line });
      }
    }
    list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    try { if (platform.afterIndex) platform.afterIndex(index, storage); } catch (e) { log("afterIndex: " + (e && e.stack || e)); }
    const text = JSON.stringify(list);
    if (text === routesText && fs.existsSync(path.join(storage, "routes.json"))) return;
    routesText = text;
    writeFile("routes.json", text);
  } catch (e) { log("cannot write routes.json: " + e.message); }
}
function writeRoutes() {
  clearTimeout(sideTimer);
  sideTimer = setTimeout(writeSide, 1000);
}

// classes.json for class pickers: after a build, and as a PHP file is saved.
let classesTimer = null;
function writeClasses(since) {
  return classes.write(index, storage, since).catch((e) => log("cannot write classes.json: " + e.message));
}
function classesSoon() {
  clearTimeout(classesTimer);
  classesTimer = setTimeout(() => index.build().then(() => writeClasses(Date.now())).catch(() => {}), 2000);
}

// The Rebuild Index command writes a new token to the "reindex" file of the
// storage folder (a plugin command cannot send a server a message). Every
// server answers with the token in reindex.ack, builds its index from nothing,
// writes the side files and then the token to reindex.done.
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
  try {
    log("rebuilding the index");
    await index.rebuildAll();
    writeSide();
    await writeClasses(t);
  } catch (e) { log("rebuild failed: " + (e && e.stack || e)); }
  // Also after a failure (the log has it): the command waits for this.
  try { writeFile("reindex.done", token); } catch (e) { log(e.message); }
}
function watchReindex() {
  reindexSeen = readToken(); // a token from before this server started is not for it
  let timer = null;
  const soon = () => { clearTimeout(timer); timer = setTimeout(checkReindex, 100); };
  // The folder, not the file: editors replace the file. Polling covers file systems without events.
  try { fs.watch(storage, (ev, name) => { if (!name || String(name) === "reindex") soon(); }).on("error", () => {}); } catch (e) { /* polling only */ }
  setInterval(checkReindex, 2000).unref();
}

function startIndex(rootUri, rootPath) {
  const root = rootPath || toPath(rootUri || "") || process.cwd();
  if (index) return;
  const t = Date.now();
  index = new Index(root, log);
  index.onRoutes = writeRoutes;
  watchReindex();
  return index.build().then(() => writeClasses(t), (e) => log("index failed: " + (e && e.stack || e)));
}

// html has no targets of its own: a platform may read its templates (platform.target).
const targetOf = { yaml: cursor.yamlTarget, xml: cursor.xmlTarget, php: cursor.phpTarget, twig: cursor.twigTarget,
  javascript: js.target, html: () => null }[mode];
const proxied = mode === "php" || mode === "javascript" && !!process.env.TABHAN_SYMFONY_UPSTREAM;

async function target(params) {
  const text = docs.get(params.textDocument.uri);
  if (text === undefined || !index) return { t: null };
  const file = toPath(params.textDocument.uri);
  const find = () => {
    let t = targetOf(text, params.position);
    try { t = platform.target(mode, text, params.position, file, index, t) || t; } catch (e) { log(String(e && e.stack || e)); }
    return t || (mode === "twig" ? twig.fileTarget(params.position, file) : null);
  };
  // JavaScript: the text alone says whether a string is ours. Everything else
  // is the upstream server's and must not wait while the index builds.
  if (mode === "javascript" && !find()) return { t: null };
  await index.refresh();
  return { t: find(), file };
}

function trackDocument(m) {
  const p = m.params || {};
  const td = p.textDocument || {};
  if (m.method === "textDocument/didOpen") docs.set(td.uri, td.text);
  else if (m.method === "textDocument/didChange" && docs.has(td.uri)) docs.set(td.uri, applyChanges(docs.get(td.uri), p.contentChanges));
  else if (m.method === "textDocument/didClose") docs.delete(td.uri);
  else return;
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

function serve() {
  if (mode === "javascript") log("typescript-language-server not found: module names only (npm install -g typescript-language-server typescript@5)");
  reader(process.stdin, (m) => {
    if (!m) return;
    if (m.method === "exit") process.exit(0);
    if (m.method && m.id === undefined) {
      try { trackDocument(m); } catch (e) { log(String(e && e.stack || e)); }
      if (m.method === "textDocument/didSave" && index) {
        index.refresh(true).catch((e) => log(String(e)));
        if (mode === "twig") { templates = null; writeRoutes(); } // a new template joins templates.json
      }
      return;
    }
    if (!m.method) return;
    handle(m).then((result) => send({ id: m.id, result: result === undefined ? null : result }),
      (e) => send({ id: m.id, error: { code: e.code || -32603, message: String(e.message || e) } }));
  });
}

// ---- php, javascript: proxy ----
function proxy() {
  let up;
  try { up = JSON.parse(process.env.TABHAN_SYMFONY_UPSTREAM || "null"); } catch (e) { up = null; }
  if (!up || !up.command) { log("no upstream server given"); process.exit(2); }
  const child = cp.spawn(up.command, up.args || [], { env: Object.assign({}, process.env, up.env || {}), stdio: ["pipe", "pipe", "inherit"] });
  child.on("error", (e) => { log("cannot start " + up.command + ": " + e.message); process.exit(127); });
  child.on("exit", (code) => process.exit(code === null ? 1 : code));
  const waiting = new Map(); // request id (as JSON) -> fn(response) merged result
  const key = (id) => JSON.stringify(id);

  reader(child.stdout, (m, raw) => {
    if (m && m.id !== undefined && !m.method && waiting.has(key(m.id))) {
      const fn = waiting.get(key(m.id));
      waiting.delete(key(m.id));
      Promise.resolve().then(() => fn(m)).then((r) => send(r), (e) => { log(String(e)); out.write(raw); });
      return;
    }
    out.write(raw);
  });

  // Client messages are handled one after another so that none overtakes another.
  let chain = Promise.resolve();
  reader(process.stdin, (m, raw) => { chain = chain.then(() => fromClient(m, raw)).catch((e) => log(String(e && e.stack || e))); });
  function fromClient(m, raw) {
    if (!m) return child.stdin.write(raw);
    if (m.method === "textDocument/didSave" && index) { index.refresh(true).catch(() => {}); if (mode === "php") classesSoon(); }
    if (m.method === "initialize") startIndex(m.params.rootUri, process.argv[3] || m.params.rootPath);
    if (m.method && m.id === undefined) trackDocument(m);
    const forward = () => child.stdin.write(raw);
    if (m.id === undefined || !m.method) return forward();
    if (m.method === "textDocument/definition") {
      return target(m.params).then(async ({ t, file }) => {
        try {
        if (!t) return forward();
        const locs = await lookup.definitionsOf(index, t, file);
        if (!locs.length) return forward();
        if (t.kind === "jsImport" || t.kind === "jsModule" && !lookup.jsModule(index, t, file).own) {
          // Node's rules are the upstream server's too: its answer wins, ours is for when it has none.
          // For a name a module gave, none also means it stopped at the import in this file.
          waiting.set(key(m.id), (r) => {
            const got = r.error || !r.result ? [] : [].concat(r.result);
            const stuck = (l) => t.kind === "jsImport" && (l.uri || l.targetUri) === m.params.textDocument.uri
              && ((l.targetSelectionRange || l.range).start.line >= t.line && (l.targetSelectionRange || l.range).start.line <= t.endLine);
            return got.length && !got.every(stuck) ? r : { id: m.id, result: locs };
          });
          return forward();
        }
        send({ id: m.id, result: locs });
        } catch (e) { log(String(e && e.stack || e)); forward(); }
      }, forward);
    }
    if (m.method === "textDocument/hover" || m.method === "textDocument/references") {
      return target(m.params).then(async ({ t, file }) => {
        try {
        if (!t || t.kind === "maybeService" && !index.service(t.id).length && !index.param(t.id).length && !index.route(t.id).length) return forward();
        if (m.method === "textDocument/hover") {
          const v = await lookup.hover(index, t, file);
          if (!v) return forward();
          waiting.set(key(m.id), (r) => {
            const res = r.result;
            if (r.error || !res) return { id: m.id, result: { contents: { kind: "markdown", value: v } } };
            const fence = (x) => (typeof x === "string" ? x : x && x.language ? "```" + x.language + "\n" + x.value + "\n```" : (x && x.value) || "");
            const c = res.contents;
            const prev = Array.isArray(c) ? c.map(fence).join("\n\n") : fence(c);
            if (!prev) return { id: m.id, result: Object.assign({}, res, { contents: { kind: "markdown", value: v } }) };
            return { id: m.id, result: Object.assign({}, res, { contents: { kind: "markdown", value: prev + "\n\n---\n\n" + v } }) };
          });
        } else {
          const extra = t.kind === "route" ? await lookup.usageRefs(index, t) : await lookup.referencesOf(index, t);
          if (!extra.length) return forward();
          waiting.set(key(m.id), (r) => ({ id: m.id, result: (r.result || []).concat(extra) }));
        }
        forward();
        } catch (e) { log(String(e && e.stack || e)); forward(); }
      }, forward);
    }
    forward();
  }
  process.stdin.on("end", () => child.stdin.end());
}

// index: builds the index once, writes the side files and ends (no server). The
// plugin runs it when a command needs those files and no server is running.
function once() {
  const token = process.argv[4];
  startIndex(null, process.argv[3]).then(() => {
    writeSide();
    if (token) { writeFile("reindex.ack", token); writeFile("reindex.done", token); }
    process.exit(0);
  }, (e) => { log(String(e && e.stack || e)); process.exit(1); });
}

if (mode === "index") once(); else if (proxied) proxy(); else serve();
