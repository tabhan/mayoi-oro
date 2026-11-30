// Entry: node server.js <yaml|xml|php> [root]
// yaml, xml: a language server for service config files.
// php: a proxy in front of Intelephense (TABHAN_SYMFONY_UPSTREAM holds its
// launch as JSON) that answers Symfony lookups and forwards everything else.
"use strict";
const cp = require("child_process");
const fs = require("fs");
const path = require("path");
const { reader, frame } = require("./rpc");
const { applyChanges, toPath } = require("./text");
const { Index } = require("./index");
const cursor = require("./cursor");
const lookup = require("./lookup");
const platform = require("./platform");

const mode = process.argv[2] || "yaml";
const out = process.stdout;
const send = (msg) => out.write(frame(msg));
const NAME = process.env.TABHAN_PLUGIN || "tabhan-symfony";
const log = (m) => process.stderr.write("[" + NAME + " " + mode + "] " + m + "\n");
const docs = new Map(); // uri -> text
let index = null;

// routes.json next to this script (the storage folder) for the Go to Route command.
let routesTimer = null, routesText = "";
function writeRoutes() {
  clearTimeout(routesTimer);
  routesTimer = setTimeout(() => {
    try {
      const list = [];
      for (const defs of index.routes.values()) {
        for (const d of defs) {
          list.push({ name: d.id, path: d.fullPath || d.path || "", methods: d.methods || [], controller: d.controller || "",
            file: path.relative(index.root, d.file), line: d.line });
        }
      }
      list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      const dir = path.dirname(process.argv[1] || ".");
      try { if (platform.afterIndex) platform.afterIndex(index, dir); } catch (e) { log("afterIndex: " + (e && e.stack || e)); }
      const text = JSON.stringify(list);
      if (text === routesText) return;
      routesText = text;
      const file = path.join(dir, "routes.json");
      const tmp = file + "." + process.pid + ".tmp";
      fs.writeFileSync(tmp, text);
      fs.renameSync(tmp, file);
    } catch (e) { log("cannot write routes.json: " + e.message); }
  }, 1000);
}

function startIndex(rootUri, rootPath) {
  const root = rootPath || toPath(rootUri || "") || process.cwd();
  if (index) return;
  index = new Index(root, log);
  index.onRoutes = writeRoutes;
  index.build().catch((e) => log("index failed: " + (e && e.stack || e)));
}

const targetOf = { yaml: cursor.yamlTarget, xml: cursor.xmlTarget, php: cursor.phpTarget, twig: cursor.twigTarget }[mode];

async function target(params) {
  const text = docs.get(params.textDocument.uri);
  if (text === undefined || !index) return { t: null };
  await index.refresh();
  const file = toPath(params.textDocument.uri);
  let t = targetOf(text, params.position);
  try { t = platform.target(mode, text, params.position, file, index, t) || t; } catch (e) { log(String(e && e.stack || e)); }
  return { t, file };
}

function trackDocument(m) {
  const p = m.params || {};
  const td = p.textDocument || {};
  if (m.method === "textDocument/didOpen") docs.set(td.uri, td.text);
  else if (m.method === "textDocument/didChange" && docs.has(td.uri)) docs.set(td.uri, applyChanges(docs.get(td.uri), p.contentChanges));
  else if (m.method === "textDocument/didClose") docs.delete(td.uri);
  else return;
  if (mode !== "php" && index) {
    const f = toPath(td.uri);
    if (f) index.setOpen(f, docs.has(td.uri) ? docs.get(td.uri) : null);
  }
}

// ---- yaml / xml: own server ----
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
      const { t } = await target(m.params);
      const v = lookup.hover(index, t);
      return v ? { contents: { kind: "markdown", value: v } } : null;
    }
    default: throw Object.assign(new Error("unhandled " + m.method), { code: -32601 });
  }
}

function serve() {
  reader(process.stdin, (m) => {
    if (!m) return;
    if (m.method === "exit") process.exit(0);
    if (m.method && m.id === undefined) {
      try { trackDocument(m); } catch (e) { log(String(e && e.stack || e)); }
      if (m.method === "textDocument/didSave" && index) index.refresh(true).catch((e) => log(String(e)));
      return;
    }
    if (!m.method) return;
    handle(m).then((result) => send({ id: m.id, result: result === undefined ? null : result }),
      (e) => send({ id: m.id, error: { code: e.code || -32603, message: String(e.message || e) } }));
  });
}

// ---- php: proxy ----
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
    if (m.method === "textDocument/didSave" && index) index.refresh(true).catch(() => {});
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
        send({ id: m.id, result: locs });
        } catch (e) { log(String(e && e.stack || e)); forward(); }
      }, forward);
    }
    if (m.method === "textDocument/hover" || m.method === "textDocument/references") {
      return target(m.params).then(async ({ t }) => {
        try {
        if (!t || t.kind === "maybeService" && !index.service(t.id).length && !index.param(t.id).length && !index.route(t.id).length) return forward();
        if (m.method === "textDocument/hover") {
          const v = lookup.hover(index, t);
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

if (mode === "php") proxy(); else serve();
