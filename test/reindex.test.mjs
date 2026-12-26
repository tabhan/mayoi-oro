// Rebuild Index (the reindex trigger file), classes.json and the index build
// without a server (mode "index"), as the plugin's commands use them.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fixtureRepo, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";
import { LAUNCHER, RESOLVER, resolverArgs } from "../plugin/launch.mjs";
import { PREFIX } from "../plugin/id.mjs";
import { classItems, declarationLine } from "../plugin/classes.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const classes = require("../src/server/classes.js");

const STORAGE = ".mayoi/tabhan-symfony";
let root, yaml;
const until = async (fn, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("timed out");
};
const stored = (name) => { try { return readFileSync(join(root, STORAGE, name), "utf8"); } catch (e) { return null; } };

before(async () => {
  root = fixtureRepo({ name: "symfony" });
  yaml = new Client(runServerResolver("tabhan-symfony.yaml", root), root);
  await yaml.initialize();
  yaml.open("config/services.yaml", "yaml");
});
after(() => yaml?.kill());

test("classes: every class file of the PSR-4 folders and the class map", async () => {
  const index = new Index(root);
  await index.build();
  const l = await classes.list(index);
  const items = await classItems(l);
  const by = Object.fromEntries(items.map((i) => [i.label, i.description]));
  assert.equal(by["App\\Service\\Newsletter"], "src/Service/Newsletter.php");
  assert.equal(by["App\\Controller\\Admin\\DashboardController"], "src/Controller/Admin/DashboardController.php");
  assert.equal(by["Acme\\DemoBundle\\Mailer\\Mailer"], "vendor/acme/demo-bundle/src/Mailer/Mailer.php");
  assert.equal(by["Composer\\InstalledVersions"], "vendor/composer/InstalledVersions.php", "from the class map");
  assert.ok(!items.some((i) => /transport/.test(i.label)), "Resources/config/transport.php is no class");
  assert.equal(new Set(items.map((i) => i.description)).size, items.length, "each file once");
  for (const i of items) assert.deepEqual(Object.keys(i), ["label", "description"], "a pick item and nothing more");
  assert.equal(classes.count(l), items.length);
  assert.deepEqual(classes.items(l), items, "classes.items.json holds the picker's items as the plugin makes them");
});

test("classes: the declaration line of the picked class", () => {
  const src = readFileSync(join(root, "src/Service/Newsletter.php"), "utf8");
  assert.equal(declarationLine(src, "App\\Service\\Newsletter"), 5);
  assert.equal(declarationLine("<?php\n\nfinal class Foo_Bar {}\n", "Foo_Bar"), 3);
  assert.equal(declarationLine("<?php\nreturn [];\n", "X"), 1);
});

test("a running server writes classes.json and routes.json to the storage folder", async () => {
  const l = JSON.parse(await until(() => stored("classes.json")));
  assert.ok((await classItems(l)).some((i) => i.label === "App\\Entity\\User"));
  await until(() => stored("routes.json"));
  assert.ok(!existsSync(join(root, STORAGE, "classes.lock")));
  assert.deepEqual(JSON.parse(await until(() => stored("classes.items.json"))), await classItems(l));
});

test("Rebuild Index: a new token in the reindex file makes the server build everything again", async () => {
  await until(() => stored("classes.json"));
  // A bundle that appears later: only a full build finds bundles.
  const dir = join(root, "src/Extra");
  mkdirSync(join(dir, "Resources/config"), { recursive: true });
  writeFileSync(join(dir, "ExtraBundle.php"), "<?php\nnamespace App\\Extra;\nclass ExtraBundle {}\n");
  writeFileSync(join(dir, "Thing.php"), "<?php\nnamespace App\\Extra;\nclass Thing {}\n");
  writeFileSync(join(dir, "Resources/config/services.yaml"), "services:\n    extra.thing:\n        class: App\\Extra\\Thing\n");
  const text = "services:\n    x:\n        parent: extra.thing\n";
  yaml.open("config/packages/late.yaml", "yaml", text);
  const at = { textDocument: { uri: yaml.uri("config/packages/late.yaml") }, position: { line: 2, character: 20 } };
  await new Promise((r) => setTimeout(r, 3100)); // past the refresh interval: a refresh alone does not find it
  assert.deepEqual(places(root, await yaml.request("textDocument/definition", at)), []);
  writeFileSync(join(root, STORAGE, "reindex"), "token-1");
  await until(() => stored("reindex.done") === "token-1");
  assert.equal(stored("reindex.ack"), "token-1");
  assert.deepEqual(places(root, await yaml.request("textDocument/definition", at)), ["src/Extra/Resources/config/services.yaml:2"]);
  assert.ok((await classItems(JSON.parse(stored("classes.json")))).some((i) => i.label === "App\\Extra\\Thing"), "classes.json is written again");
  // An index file that was deleted comes back, though its content did not change.
  rmSync(join(root, STORAGE, "routes.json"));
  writeFileSync(join(root, STORAGE, "reindex"), "token-1b");
  await until(() => stored("reindex.done") === "token-1b");
  assert.ok(JSON.parse(stored("routes.json")).length > 0);
});

test("mode index: the resolver and the server build the index files without a language server", async () => {
  const dir = fixtureRepo({ name: "symfony" });
  // The resolver as small arguments (resolverArgs), as the servers' own launch has it.
  const args = resolverArgs("index");
  for (const a of args) assert.ok(Buffer.byteLength(a) < 32 * 1024, "an argument of " + Buffer.byteLength(a) + " bytes");
  assert.equal(args.slice(2).join(""), RESOLVER);
  const r = spawnSync("sh", ["-c", LAUNCHER, "tabhan-symfony", ...args], { cwd: dir, input: JSON.stringify({ settings: {} }), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  // As one argument it still runs, while it is under the system's limit for one.
  const one = spawnSync("sh", ["-c", LAUNCHER, "tabhan-symfony", RESOLVER, "index"], { cwd: dir, input: JSON.stringify({ settings: {} }), encoding: "utf8" });
  assert.equal(one.stdout, r.stdout, one.stderr);
  const launch = JSON.parse(r.stdout);
  assert.equal(launch.args.at(-2), "index");
  // As plugin/symfony.ts runs it: process.run takes no environment, env sets the launch's.
  assert.equal(launch.env.TABHAN_PLUGIN, PREFIX);
  const vars = Object.entries(launch.env).map(([k, v]) => k + "=" + v);
  const b = spawnSync("env", vars.concat(launch.command, launch.args, "token-2"), { cwd: dir, encoding: "utf8" });
  assert.equal(b.status, 0, b.stderr);
  const read = (n) => readFileSync(join(dir, STORAGE, n), "utf8");
  assert.ok(JSON.parse(read("routes.json")).some((x) => x.name === "app_home"));
  assert.ok((await classItems(JSON.parse(read("classes.json")))).length > 5);
  assert.equal(read("reindex.done"), "token-2");
  assert.deepEqual(JSON.parse(read("classes.items.json")), await classItems(JSON.parse(read("classes.json"))));
});

test("mode html: a server for a platform's templates; it has no answers of its own", async () => {
  const launch = runServerResolver("tabhan-symfony.yaml", root);
  const c = new Client({ ...launch, args: launch.args.map((a) => (a === "yaml" ? "html" : a)) }, root);
  try {
    const init = await c.initialize();
    assert.equal(init.serverInfo.name, "tabhan-symfony-html");
    c.open("templates/page.html", "html", "<p><%- _.__('x') %></p>\n");
    const at = { textDocument: { uri: c.uri("templates/page.html") }, position: { line: 0, character: 16 } };
    assert.deepEqual(await c.request("textDocument/definition", at), []);
    assert.equal(await c.request("textDocument/hover", at), null);
  } finally { c.kill(); }
});

test("the plugin's index command passes the resolver in parts, never as one argument", () => {
  const src = readFileSync(new URL("../plugin/symfony.ts", import.meta.url), "utf8");
  // sh gets the parts; RESOLVER is for the node fallback, which sends a script this long on stdin (plugin/node.mjs).
  assert.match(src, /runner\.parts\(resolverArgs\("index"\), RESOLVER, \["index"\]/);
  assert.doesNotMatch(src.replace(/runner\.parts\(resolverArgs\("(index|detect)"\), RESOLVER/g, "").replace(/import \{ RESOLVER[^\n]*\n/, ""), /\bRESOLVER\b/);
});
