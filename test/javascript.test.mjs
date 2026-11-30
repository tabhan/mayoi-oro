// The javascript server: module names open their files; everything else is
// typescript-language-server's when it is installed (the proxy in front of it).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fixtureRepo, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";

const require = createRequire(import.meta.url);
const js = require("../src/server/js.js");
const ID = "tabhan-symfony.javascript";
const APP = "assets/app.js";
const AMD = "assets/legacy.js";
const installed = spawnSync("sh", ["-c", "command -v typescript-language-server"]).status === 0;

// An upstream server that answers definitions on the first line with nothing
// and elsewhere with line 100 of the same file.
const FAKE = `#!/usr/bin/env node
let buf = Buffer.alloc(0);
const send = (m) => { const b = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...m })); process.stdout.write("Content-Length: " + b.length + "\\r\\n\\r\\n"); process.stdout.write(b); };
process.stdin.on("data", (c) => {
  buf = Buffer.concat([buf, c]);
  for (;;) {
    const end = buf.indexOf("\\r\\n\\r\\n");
    if (end < 0) return;
    const len = Number(/Content-Length: (\\d+)/i.exec(buf.subarray(0, end).toString())[1]);
    if (buf.length < end + 4 + len) return;
    const m = JSON.parse(buf.subarray(end + 4, end + 4 + len).toString());
    buf = buf.subarray(end + 4 + len);
    if (m.id === undefined) continue;
    const p = m.params || {};
    if (m.method === "initialize") send({ id: m.id, result: { capabilities: { definitionProvider: true, hoverProvider: true, renameProvider: true }, serverInfo: { name: "fake" } } });
    else if (m.method === "textDocument/definition") send({ id: m.id, result: p.position.line === 0 ? [] : [{ uri: p.textDocument.uri, range: { start: { line: 99, character: 0 }, end: { line: 99, character: 1 } } }] });
    else if (m.method === "textDocument/hover") send({ id: m.id, result: { contents: { kind: "markdown", value: "fake hover" } } });
    else send({ id: m.id, result: null });
  }
});
`;

let root, alone, proxied, real;

before(async () => {
  root = fixtureRepo({ name: "symfony" });
  alone = new Client(runServerResolver(ID, root, { javascriptPath: "no-such-typescript-language-server" }), root);
  const fake = join(mkdtempSync(join(tmpdir(), "tabhan-fake-")), "fake-tsls");
  writeFileSync(fake, FAKE);
  chmodSync(fake, 0o755);
  proxied = new Client(runServerResolver(ID, root, { javascriptPath: fake, javascriptArgs: [] }), root);
  if (installed) real = new Client(runServerResolver(ID, root), root);
  for (const c of [alone, proxied, real]) {
    if (!c) continue;
    // An installed server may find no TypeScript it can use (the fixture has none): then its test is skipped.
    if (c === real) { try { await c.initialize(); } catch (e) { real.kill(); real = null; continue; } } else await c.initialize();
    c.open(APP, "javascript");
    c.open(AMD, "javascript");
  }
});

after(() => { for (const c of [alone, proxied, real]) c?.kill(); });

const def = async (c, file, needle, offset = 3, n = 0) => places(root, await c.request("textDocument/definition", c.at(file, needle, offset, n)));

test("module strings are told from other strings", () => {
  const at = (text, needle) => {
    const i = text.indexOf(needle);
    const line = text.slice(0, i).split("\n").length - 1;
    return js.target(text, { line, character: i - text.lastIndexOf("\n", i) + 1 });
  };
  for (const src of ["import a from 'm/x';", "import {\n  a,\n  b\n} from \"m/x\";", "import 'm/x';", "export * from 'm/x';", "const a = import('m/x');",
    "var a = require('m/x');", "define(['a', 'm/x'], function() {});", "define('name', [\n  'a', /* c */\n  'm/x'\n], f);", "require(['m/x'], f);"]) {
    assert.deepEqual(at(src, "m/x"), { kind: "jsModule", name: "m/x" }, src);
  }
  for (const src of ["var a = 'm/x';", "call('m/x');", "var l = ['a', 'm/x'];", "define(['a'], function() { return ['m/x']; });", "from('a b m/x')",
    "x.require('m/x');", "$.import('m/x');", "obj.define(['m/x']);"]) {
    assert.equal(at(src, "m/x"), null, src);
  }
  // A list full of comments followed by a plain string fails fast.
  const long = "define([" + "'a', /* c */ ".repeat(200) + "'b'], function() { var s = 'm/x'; });";
  const t = Date.now();
  assert.equal(at(long, "m/x"), null);
  assert.ok(Date.now() - t < 200, "slow: " + (Date.now() - t) + " ms");
  assert.deepEqual(at("define([" + "'a', /* c */ // d\n".repeat(200) + "'m/x'], f);", "m/x"), { kind: "jsModule", name: "m/x" });
});

test("a file comes before a folder of the same name; a package's main before its index", () => {
  const dir = mkdtempSync(join(tmpdir(), "tabhan-js-"));
  for (const d of ["lib/menu", "node_modules/kit/src"]) mkdirSync(join(dir, d), { recursive: true });
  for (const f of ["app.js", "lib/menu.js", "lib/menu/index.js", "node_modules/kit/index.js", "node_modules/kit/src/main.js"]) writeFileSync(join(dir, f), "");
  writeFileSync(join(dir, "node_modules/kit/package.json"), JSON.stringify({ main: "src/main" }));
  const r = (name) => js.resolve(dir, name, join(dir, "app.js"))?.replace(dir + "/", "") ?? null;
  assert.equal(r("./lib/menu"), "lib/menu.js");
  assert.equal(r("./lib/menu/index"), "lib/menu/index.js");
  assert.equal(r("kit"), "node_modules/kit/src/main.js");
  assert.equal(r("kit/index"), "node_modules/kit/index.js");
  assert.equal(r("nope"), null);
});

test("resolver: without typescript-language-server the server runs on its own", () => {
  const r = runServerResolver(ID, root, { javascriptPath: "no-such-typescript-language-server" });
  assert.match(r.command, /node$/);
  assert.deepEqual(r.args.slice(1), ["javascript", root]);
  assert.equal(r.env.TABHAN_SYMFONY_UPSTREAM, undefined);
});

test("resolver: an installed typescript-language-server runs behind the server", () => {
  const r = proxied.launch;
  assert.match(r.command, /node$/);
  const up = JSON.parse(r.env.TABHAN_SYMFONY_UPSTREAM);
  assert.match(up.command, /fake-tsls$/);
  assert.deepEqual(up.args, []);
  assert.ok(up.env.PATH.length > 0);
  const t = runServerResolver(ID, root, { javascriptPath: up.command, tsserverPath: "/opt/ts/lib/tsserver.js" });
  assert.deepEqual(t.initializationOptions, { tsserver: { path: "/opt/ts/lib/tsserver.js" } });
  assert.deepEqual(JSON.parse(t.env.TABHAN_SYMFONY_UPSTREAM).args, ["--stdio"]);
});

test("on its own: ES module names open their files", async () => {
  assert.deepEqual(await def(alone, APP, "'./lib/greet'"), ["assets/lib/greet.js:1"]);
  assert.deepEqual(await def(alone, APP, "\"widget-kit\""), ["node_modules/widget-kit/dist/index.js:1"]);
  assert.deepEqual(await def(alone, APP, "'widget-kit/dist/extra'"), ["node_modules/widget-kit/dist/extra.js:1"]);
  assert.deepEqual(await def(alone, APP, "'./lib/menu.js'"), ["assets/lib/menu.js:1"]);
  assert.deepEqual(await def(alone, APP, "import('./lib/menu')", 10), ["assets/lib/menu.js:1"]);
});

test("on its own: AMD dependencies and require() open their files", async () => {
  assert.deepEqual(await def(alone, AMD, "'./lib/greet'"), ["assets/lib/greet.js:1"]);
  assert.deepEqual(await def(alone, AMD, "'text!./lib/menu.js'"), ["assets/lib/menu.js:1"]);
  assert.deepEqual(await def(alone, AMD, "'widget-kit'"), ["node_modules/widget-kit/dist/index.js:1"]);
  assert.deepEqual(await def(alone, AMD, "require('./lib/menu')", 10), ["assets/lib/menu.js:1"]);
  assert.deepEqual(await def(alone, AMD, "'missing/module'"), []);
});

test("on its own: other strings and code have no answer; hover names the file", async () => {
  assert.deepEqual(await def(alone, APP, "'not a module'"), []);
  assert.deepEqual(await def(alone, APP, "greet(note)", 1), []);
  assert.deepEqual(await def(alone, AMD, "'use strict'"), []);
  const h = await alone.request("textDocument/hover", alone.at(AMD, "'widget-kit'", 3));
  assert.equal(h.contents.value, "**module** `widget-kit` — `node_modules/widget-kit/dist/index.js`");
  assert.equal(await alone.request("textDocument/hover", alone.at(APP, "greet(note)", 1)), null);
});

test("proxy: the upstream server answers code and its capabilities pass through", async () => {
  const init = await proxied.request("textDocument/definition", proxied.at(APP, "greet(note)", 1));
  assert.deepEqual(places(root, init), ["assets/app.js:100"]);
  assert.deepEqual(await def(proxied, APP, "'not a module'"), ["assets/app.js:100"]);
  assert.equal((await proxied.request("textDocument/hover", proxied.at(APP, "greet(note)", 1))).contents.value, "fake hover");
});

test("proxy: a module name is the upstream's when it has an answer, else ours", async () => {
  assert.deepEqual(await def(proxied, APP, "'./lib/greet'"), ["assets/lib/greet.js:1"], "upstream had none (line 1)");
  assert.deepEqual(await def(proxied, APP, "\"widget-kit\""), ["assets/app.js:100"], "upstream answered");
  assert.deepEqual(await def(proxied, AMD, "'missing/module'"), ["assets/legacy.js:100"], "unknown to us: forwarded");
  const h = await proxied.request("textDocument/hover", proxied.at(AMD, "'widget-kit'", 3));
  assert.match(h.contents.value, /^fake hover\n\n---\n\n\*\*module\*\* `widget-kit`/);
});

test("with typescript-language-server: code and module names both work", { skip: !installed }, async (t) => {
  if (!real) return t.skip("typescript-language-server found no TypeScript 5 or 6");
  assert.deepEqual(await def(real, APP, "greet(note)", 1), ["assets/app.js:1"]);
  assert.deepEqual(await def(real, APP, "greet(note)", 7), ["assets/app.js:7"]);
  const r = await def(real, APP, "'./lib/greet'");
  assert.equal(r.length, 1);
  assert.match(r[0], /^assets\/lib\/greet\.js:1$/);
  const h = await real.request("textDocument/hover", real.at(APP, "greet(note)", 1));
  assert.match(JSON.stringify(h.contents), /greet/);
});
