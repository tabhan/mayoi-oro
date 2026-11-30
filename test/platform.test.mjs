// The platform extension hooks (src/server/platform.js), driven with a stub
// in this process: indexing, lookups, usages, definitions, references, hover.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fixtureRepo } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const platform = require("../src/server/platform.js");
const { Index } = require("../src/server/index.js");
const lookup = require("../src/server/lookup.js");

const saved = { ...platform };
let root, index;

before(async () => {
  root = fixtureRepo({ name: "symfony" });
  mkdirSync(join(root, "extras"));
  writeFileSync(join(root, "extras/widgets.yaml"), "w1: first\nw2: second\n");
  writeFileSync(join(root, "extras/user.yaml"), "use: w2\n");
  Object.assign(platform, {
    extraFiles: () => [join(root, "extras/widgets.yaml")],
    indexFile: (idx, file, text) => (file.endsWith("widgets.yaml")
      ? text.split("\n").filter(Boolean).map((l, line) => ({ kind: "widget", name: l.split(":")[0], line, character: 0, length: 2 })) : []),
    usageFile: (f) => f.endsWith("extras/user.yaml"),
    usages: (idx, text, f) => (f.endsWith("user.yaml") ? [{ type: "widget", id: "w2", line: 0, character: 5, length: 2 }] : []),
    definitions: (idx, t) => (t.kind === "widget" ? idx.platformDefs("widget", t.name) : null),
    references: async (idx, t) => (t.kind === "widget" ? (await idx.usages()).list.filter((u) => u.type === "widget" && u.id === t.name) : null),
    hover: (idx, t) => (t.kind === "widget" ? "**widget** `" + t.name + "`" : null),
    jsModule: (idx, name) => (name.startsWith("app/") ? join(idx.root, "assets/lib", name.slice(4) + ".js") : null),
  });
  index = new Index(root);
  await index.build();
  // A usage file outside the Twig and PHP folders is reached through the viewDirs only: add one.
  index.viewDirs = [...(index.viewDirs || []), join(root, "extras")];
});

after(() => Object.assign(platform, saved));

test("extra files are indexed and the platform's definitions are kept per file", () => {
  assert.deepEqual(index.platformDefs("widget", "w2").map((d) => [d.file.replace(root + "/", ""), d.line]), [["extras/widgets.yaml", 1]]);
  assert.deepEqual(index.platformDefs("widget", "nope"), []);
  assert.deepEqual(index.platformDefs("other", "w1"), []);
});

test("an open document replaces the file's platform definitions", () => {
  const f = join(root, "extras/widgets.yaml");
  index.setOpen(f, "w1: a\nw3: c\n");
  assert.equal(index.platformDefs("widget", "w3").length, 1);
  assert.equal(index.platformDefs("widget", "w2").length, 0);
  index.setOpen(f, null);
});

test("lookups call the platform for its own targets only", async () => {
  await new Promise((r) => setTimeout(r, 50));
  const locs = lookup.definitions(index, { kind: "widget", name: "w1" }, null);
  assert.equal(locs.length, 1);
  assert.equal(locs[0].range.start.line, 0);
  assert.match(lookup.hover(index, { kind: "widget", name: "w1" }), /widget/);
  assert.equal(lookup.hover(index, { kind: "service", id: "app.newsletter" }).includes("service"), true);
  const refs = await lookup.referencesOf(index, { kind: "widget", name: "w2" });
  assert.deepEqual(refs.map((l) => l.uri.split("/").pop() + ":" + l.range.start.character), ["user.yaml:5"]);
});

test("useReferences makes a definitions request list references", async () => {
  const r = await lookup.definitionsOf(index, { kind: "widget", name: "w2", useReferences: true });
  assert.equal(r.length, 1);
  assert.ok(r[0].uri.endsWith("user.yaml"));
});

test("jsModule names a module's file before Node's rules; the stub leaves it to them", () => {
  const from = join(root, "assets/app.js");
  const t = { kind: "jsModule", name: "app/greet" };
  assert.deepEqual(lookup.jsModule(index, t, from), { file: join(root, "assets/lib/greet.js"), own: true });
  assert.ok(lookup.definitions(index, t, from)[0].uri.endsWith("assets/lib/greet.js"));
  assert.equal(lookup.hover(index, t, from), "**module** `app/greet` — `assets/lib/greet.js`");
  assert.deepEqual(lookup.jsModule(index, { kind: "jsModule", name: "./lib/menu" }, from), { file: join(root, "assets/lib/menu.js"), own: false });
  assert.equal(saved.jsModule(index, "app/greet", from), null);
});
