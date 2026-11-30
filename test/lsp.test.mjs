// Smoke test: starts Intelephense the way the resolver says and checks the
// free-tier features on the fixture project. Skipped when intelephense is not
// installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { fixtureRepo, runResolver } from "./helpers.mjs";

const installed = spawnSync("sh", ["-c", "command -v intelephense"]).status === 0;
let root, server, nextId = 1, buffer = Buffer.alloc(0);
const pending = new Map();
const notes = [];
const waiters = [];
let configuration;

function send(msg) {
  const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...msg }));
  server.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
  server.stdin.write(body);
}
function request(method, params) {
  const id = nextId++;
  send({ id, method, params });
  return new Promise((res, rej) => pending.set(id, { res, rej }));
}
function waitNote(pred, ms = 60000) {
  const hit = notes.find(pred);
  if (hit) return Promise.resolve(hit);
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error("timed out waiting for notification")), ms);
    waiters.push({ pred, res: (m) => { clearTimeout(t); res(m); } });
  });
}
function onMessage(m) {
  if (m.id !== undefined && m.method) {
    // Server request: answer like Mayoi does.
    let result = null;
    if (m.method === "workspace/configuration") {
      result = m.params.items.map((it) =>
        (it.section || "").split(".").filter(Boolean).reduce((v, k) => (v && typeof v === "object" ? v[k] : null), configuration) ?? null);
    }
    send({ id: m.id, result });
  } else if (m.id !== undefined) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
  } else {
    notes.push(m);
    for (const w of waiters.splice(0)) (w.pred(m) ? w.res(m) : waiters.push(w));
  }
}
function onData(chunk) {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const end = buffer.indexOf("\r\n\r\n");
    if (end < 0) return;
    const len = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, end).toString())[1]);
    if (buffer.length < end + 4 + len) return;
    onMessage(JSON.parse(buffer.subarray(end + 4, end + 4 + len).toString()));
    buffer = buffer.subarray(end + 4 + len);
  }
}

const uri = (rel) => pathToFileURL(join(root, rel)).href;
const main = () => uri("src/App/Main.php");
const pos = (line, character) => ({ textDocument: { uri: main() }, position: { line, character } });
const first = (r) => (Array.isArray(r) ? r[0] : r);
const target = (loc) => loc.uri ?? loc.targetUri;

before(async () => {
  if (!installed) return;
  root = fixtureRepo();
  const launch = runResolver(root);
  configuration = launch.configuration;
  server = spawn(launch.command, launch.args, { env: { ...process.env, ...launch.env }, stdio: ["pipe", "pipe", "inherit"] });
  server.stdout.on("data", onData);
  await request("initialize", {
    processId: process.pid, rootUri: pathToFileURL(root).href,
    workspaceFolders: [{ uri: pathToFileURL(root).href, name: "fixture" }],
    initializationOptions: launch.initializationOptions,
    capabilities: { workspace: { configuration: true, workspaceFolders: true }, textDocument: { publishDiagnostics: {} } },
  });
  send({ method: "initialized", params: {} });
  await waitNote((m) => m.method === "indexingEnded");
  send({ method: "textDocument/didOpen", params: { textDocument: {
    uri: main(), languageId: "php", version: 1, text: readFileSync(join(root, "src/App/Main.php"), "utf8") } } });
});

after(() => server?.kill());

test("definition across namespaces opens the class file", { skip: !installed }, async () => {
  const loc = first(await request("textDocument/definition", pos(11, 25)));
  assert.equal(target(loc), uri("src/Lib/Greeter.php"));
});

test("definition into vendor (gitignored but never excluded)", { skip: !installed }, async () => {
  const loc = first(await request("textDocument/definition", pos(12, 22)));
  assert.equal(target(loc), uri("vendor/acme/lib/src/Tool.php"));
});

test("definition from a use statement", { skip: !installed }, async () => {
  const loc = first(await request("textDocument/definition", pos(5, 18)));
  assert.equal(target(loc), uri("src/Lib/Greeter.php"));
});

test("hover shows the method's doc", { skip: !installed }, async () => {
  const h = await request("textDocument/hover", pos(14, 27));
  assert.match(JSON.stringify(h.contents), /Says hello/);
});

test("completion offers methods", { skip: !installed }, async () => {
  const r = await request("textDocument/completion", pos(14, 25));
  const items = Array.isArray(r) ? r : r.items;
  assert.ok(items.some((i) => i.label === "greet"), items.map((i) => i.label).join(","));
});

test("diagnostics report an undefined function", { skip: !installed }, async () => {
  const d = await waitNote((m) => m.method === "textDocument/publishDiagnostics" && m.params.uri === main()
    && m.params.diagnostics.length > 0);
  assert.match(JSON.stringify(d.params.diagnostics), /undefined_function_xyz/);
});

test("gitignored var/ is not indexed", { skip: !installed }, async () => {
  const syms = await request("workspace/symbol", { query: "CachedOnlyClass" });
  assert.equal((syms || []).length, 0, JSON.stringify(syms));
  const tool = await request("workspace/symbol", { query: "Tool" });
  assert.ok(tool.some((s) => s.name === "Tool"));
});
