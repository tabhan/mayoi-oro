// Speed and robustness of the servers: nothing waits behind the index, a burst of changes
// costs one parse, scans are shared and kept, the proxy survives its upstream, and no
// input makes a pattern run for seconds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fixtureRepo, repo, runServerResolver } from "./helpers.mjs";
import { Client } from "./client.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const platform = require("../src/server/platform.js");
const classes = require("../src/server/classes.js");
const files = require("../src/server/files.js");
const yaml = require("../src/server/yaml.js");
const xml = require("../src/server/xml.js");
const php = require("../src/server/php.js");
const js = require("../src/server/js.js");
const twig = require("../src/server/twig.js");

// The plugin's name: a fork runs these tests under its own.
const NAME = JSON.parse(readFileSync(join(repo, "plugin.json"), "utf8")).name;
const STORAGE = ".mayoi/" + NAME;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const v = await fn();
    if (v) return v;
    await sleep(25);
  }
  throw new Error("timed out");
};
const ms = (fn) => { const t = process.hrtime.bigint(); fn(); return Number(process.hrtime.bigint() - t) / 1e6; };
// A dead process id: one that just ended.
const deadPid = () => spawnSync(process.execPath, ["-e", "console.log(process.pid)"], { encoding: "utf8" }).stdout.trim();

// ---- patterns ----

test("no line makes a scanner run for seconds", () => {
  const N = 80000, LIMIT = 1000; // each took 6 to 16 s before at this size, where a time is noted (for half the size)
  const cases = {
    "yaml key: a run of blanks and no colon (1.6 s)": () => yaml.lines("a" + " ".repeat(N) + "b\n"),
    "yaml inline map: blanks and no colon": () => yaml.inlineMap("{a" + " ".repeat(N) + "b}", 0),
    "php imports: empty lines (2.7 s)": () => php.imports("<?php\n" + "\n".repeat(N) + "x"),
    "php imports: use statements that never end": () => php.imports("<?php\n" + "use A\\B\n".repeat(N)),
    "php traits: empty lines (4.2 s)": () => php.traitsOf("<?php class A {\n" + "\n".repeat(N) + "x"),
    "php traits: a use that never ends": () => php.traitsOf("<?php class A {\n" + "use A,\n".repeat(N)),
    "js imports: imports without from (2 s)": () => js.imports("import x\n".repeat(N)),
    "js imports: blanks after import": () => js.imports("import" + " ".repeat(N) + "x"),
    "js imports: braces that never close": () => js.imports("const {a\n".repeat(N)),
    "js imports: dependency lists that never close": () => js.imports("define(['a',\n".repeat(N)),
    "js exported member: a line of blanks (2.5 s)": () => js.exported("export default X;\n" + " ".repeat(N) + "x\n", "default", "foo"),
    "js exported: return with blanks": () => js.exported("return x" + " ".repeat(N) + "y\n", "default"),
    "js exported: function with blanks": () => js.exported("export default foo;\nfunction" + " ".repeat(N) + "(\n", "default"),
    "js exported: a long name in export braces": () => js.exported("export {" + "a".repeat(N) + "\n", "foo"),
    "xml: comments that never end (20 s)": () => xml.tags("<a>" + "<!-- x ".repeat(N * 10)),
    "xml: CDATA that never ends": () => xml.tags("<a>" + "<![CDATA[ x ".repeat(N * 5)),
    "twig usages: a minified line": () => twig.usages("'" + "\\'a.twig ".repeat(N) + "\n", true),
  };
  for (const [name, fn] of Object.entries(cases)) {
    const t = ms(fn);
    if (process.env.SHOW_TIMES) console.log(Math.round(t) + " ms  " + name);
    assert.ok(t < LIMIT, name + " took " + Math.round(t) + " ms");
  }
});

test("the hardened patterns read what they read before", () => {
  assert.deepEqual(yaml.lines("  key  : value\n'q k' : v\n- a: b\n").map((l) => [l.key, l.value, l.keyLen, l.valueCol]),
    [["key", "value", 3, 9], ["q k", "v", 5, 8], ["a", "b", 1, 5]]);
  assert.deepEqual(yaml.inlineMap("{ a : 1, 'b': x }", 0), { a: { value: "1", col: 6 }, b: { value: "x", col: 14 } });
  const ctx = php.imports("<?php\n\nnamespace App\\X;\n\nuse A\\B;\nuse C\\{D, E as F};\n  use G\\H as I,\n    J\\K;\nuse function a\\b;\n\nclass Y {\n    use T;\n}\n");
  assert.equal(ctx.ns, "App\\X");
  assert.deepEqual([...ctx.uses], [["b", "A\\B"], ["d", "C\\D"], ["f", "C\\E"], ["i", "G\\H"], ["k", "J\\K"]]);
  assert.deepEqual(php.traitsOf("<?php\nnamespace N;\nuse A\\T1;\nclass Y {\n    use T1,\n        T2;\n    use T3 { a as b; }\n}\n"), ["A\\T1", "N\\T2", "N\\T3"]);
  const src = "import a, {b as c,\n  d} from './m';\nimport * as ns from \"n\";\nimport 'side';\nimport e from 'e';\nconst { f: g, h } = require('r');\n"
    + "define(['x', 'y'], function (X, Y) {});\n";
  assert.deepEqual([...js.imports(src)].map(([k, v]) => [k, v.module, v.name, v.line, v.endLine]), [
    ["c", "./m", "b", 0, 1], ["d", "./m", "d", 0, 1], ["a", "./m", "default", 0, 1], ["ns", "n", "*", 2, 2], ["e", "e", "default", 4, 4],
    ["g", "r", "f", 5, 5], ["h", "r", "h", 5, 5], ["X", "x", "default", 6, 6], ["Y", "y", "default", 6, 6]]);
  const mod = "const A = {\n    start() {},\n    *gen() {},\n    stop: function () {},\n};\nfunction * make() {}\nexport { A as B, make };\nexport default A;\n";
  assert.deepEqual(js.exported(mod, "default", "gen"), { line: 2, character: 5, found: true });
  assert.deepEqual(js.exported(mod, "B", "stop"), { line: 3, character: 4, found: true });
  assert.equal(js.exported(mod, "make").line, 5);
  assert.equal(js.exported("x();\nreturn Thing ;  \n".replace("x();", "function Thing() {}"), "default").line, 0);
  const tags = xml.tags("<?xml version=\"1.0\"?>\n<!-- <service id=\"no\"/> -->\n<a x=\"1\"><![CDATA[<b/>]]><c y='2'/>t</a><!-- open");
  assert.deepEqual(tags.map((t) => (t.close ? "/" : "") + t.name), ["a", "c", "/a"]);
  assert.equal(tags[1].attrs.y.value, "2");
  // A comment that is being typed hides nothing: the tags after it are still read.
  assert.deepEqual(xml.tags("<a><!-- x <b id='1'/></a><!-- y <c id='2'/>").map((t) => (t.close ? "/" : "") + t.name), ["a", "b", "/a", "c"]);
  assert.deepEqual([...js.imports("const { f: g, h = 1, k } = require('r');\n").keys()], ["g", "k"], "a default value leaves the other names");
});

// ---- reading files ----

test("one size cap for every file that is read, checked before the read", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tabhan-cap-"));
  const big = join(dir, "big.js"), small = join(dir, "small.js");
  writeFileSync(big, "export const a = 1;\n" + "x".repeat(files.MAX_SIZE));
  writeFileSync(small, "export const a = 1;\n");
  assert.equal(files.readText(big), null);
  assert.equal(files.readText(small), "export const a = 1;\n");
  assert.equal(files.readText(join(dir, "none.js")), null);
  assert.equal((await files.readStat(big)).text, null);
  assert.equal((await files.readStat(small)).text, "export const a = 1;\n");
  // The index: a config file over the cap is known but holds nothing; the usage scan leaves it out.
  const root = fixtureRepo({ name: "symfony" });
  writeFileSync(join(root, "config/packages/huge.yaml"), "services:\n    app.huge:\n        class: App\\Service\\Newsletter\n" + "#".repeat(files.MAX_SIZE));
  writeFileSync(join(root, "templates/huge.html.twig"), "{% extends 'base.html.twig' %}\n" + " ".repeat(files.MAX_SIZE));
  const index = new Index(root);
  await index.build();
  assert.ok(index.files.has(join(root, "config/packages/huge.yaml")));
  assert.deepEqual(index.service("app.huge"), []);
  assert.ok(!(await index.usages()).files.has(join(root, "templates/huge.html.twig")));
  // A module too large to be a source file is not read for its exports.
  const lookup = require("../src/server/lookup.js");
  writeFileSync(join(root, "assets/huge.js"), "export const a = 1;\n" + "/".repeat(files.MAX_SIZE));
  writeFileSync(join(root, "assets/user.js"), "import {a} from './huge';\n");
  assert.deepEqual(lookup.definitions(index, { kind: "jsImport", module: "./huge", name: "a", line: 0, endLine: 0 }, join(root, "assets/user.js")), []);
  assert.equal(js.imports("import a from 'b';\n" + " ".repeat(files.MAX_SIZE)).size, 0);
  assert.equal(js.imports("import a from 'b';\n" + " ".repeat(600000)).size, 1, "the cap is the shared one, not 500 KB");
});

// ---- the index ----

const SVC = "config/services.yaml";
async function built() {
  const root = fixtureRepo({ name: "symfony" });
  const index = new Index(root);
  await index.build();
  return { root, index, file: join(root, SVC), text: readFileSync(join(root, SVC), "utf8") };
}
// Everything the lookups read, in a form that compares.
function shape(index) {
  const m = (map) => [...map].map(([k, l]) => [k, l.map((d) => d.file + ":" + d.line + ":" + d.character)]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { services: m(index.services), params: m(index.params), classes: m(index.classes), serviceRefs: m(index.serviceRefs),
    paramRefs: m(index.paramRefs), routes: [...index.routes].map(([k, l]) => [k, l.map((d) => d.file + ":" + d.line + ":" + d.fullPath)]).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    byController: [...index.routesByController.keys()].sort(), prototypes: index.prototypes.map((d) => d.file + ":" + d.line),
    twig: Object.keys(index.twig).map((k) => m(index.twig[k])), platform: [...index._platform].map(([k, v]) => [k, m(v)]) };
}

test("a burst of document changes costs one parse, at the next read", async () => {
  const { index, file, text } = await built();
  const saved = platform.indexFile;
  let parses = 0;
  platform.indexFile = (idx, f, t) => { if (f === file) parses++; return saved(idx, f, t); };
  try {
    for (let i = 0; i < 100; i++) index.setOpen(file, text + "\n    app.burst" + i + ":\n        class: App\\Service\\Newsletter\n");
    assert.equal(parses, 0, "nothing is parsed while the changes come in");
    assert.equal(index.service("app.burst99").length, 1, "the last text is what a read sees");
    assert.equal(index.service("app.burst98").length, 0);
    assert.equal(parses, 1);
    // Without a read, the change is taken in shortly after (for the side files).
    index.setOpen(file, text + "\n    app.later:\n        class: App\\Service\\Newsletter\n");
    await sleep(400);
    assert.equal(parses, 2);
    assert.equal(index._m.services.has("app.later"), true);
  } finally { platform.indexFile = saved; }
});

test("a changed file is put into the maps alone, with the result a full rebuild gives", async () => {
  const { root, index, file, text } = await built();
  const routes = join(root, "config/routes.yaml"), rtext = readFileSync(routes, "utf8");
  let rebuilds = 0;
  const full = index._rebuild.bind(index);
  index._rebuild = () => { rebuilds++; full(); };
  const steps = [
    () => index.setOpen(file, text + "\n    app.added:\n        class: App\\Service\\Newsletter\n    app.user2:\n        parent: app.added\n        arguments: ['%app.sender%']\n"),
    () => index.setOpen(file, text.replace("app.newsletter:", "app.renamed:")),
    () => index.setOpen(routes, rtext + "\nextra_route:\n    path: /extra\n    controller: App\\Controller\\HomeController::index\n"),
    () => index.setOpen(routes, "# nothing\n"),
    () => index.setOpen(routes, rtext),
    () => index.setOpen(file, text),
  ];
  const first = JSON.stringify(shape(index));
  for (const [i, step] of steps.entries()) {
    step();
    const got = JSON.stringify(shape(index));
    assert.equal(rebuilds, 0, "no full rebuild for one file");
    full();
    assert.equal(got, JSON.stringify(shape(index)), "step " + i + " differs from a full rebuild");
  }
  assert.equal(JSON.stringify(shape(index)), first, "back to the first state");
  assert.ok(index.route("app_home").length > 0);
});

test("the index keeps answering from what it has while Rebuild Index builds a new one", async () => {
  const { root, index } = await built();
  mkdirSync(join(root, "src/Extra/Resources/config"), { recursive: true });
  writeFileSync(join(root, "src/Extra/ExtraBundle.php"), "<?php\nnamespace App\\Extra;\nclass ExtraBundle {}\n");
  writeFileSync(join(root, "src/Extra/Resources/config/services.yaml"), "services:\n    extra.thing:\n        class: App\\Extra\\Thing\n");
  const before = index.files.size;
  const done = index.rebuildAll();
  assert.equal(index.rebuildAll(), done, "one rebuild at a time");
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setImmediate(r));
    if (index.service("extra.thing").length) break; // already swapped: a small project builds fast
    assert.equal(index.files.size, before, "the old files are still there");
    assert.equal(index.service("app.newsletter").length, 1);
    assert.equal(index.isReady, true);
  }
  await done;
  assert.equal(index.service("extra.thing").length, 1, "the new index came in");
  assert.equal(index.service("app.newsletter").length, 1);
});

test("a failed build does not end the index: the next build tries again", async () => {
  const root = fixtureRepo({ name: "symfony" });
  const index = new Index(root);
  const fill = index._fill.bind(index);
  let calls = 0;
  index._fill = (t) => { if (calls++ === 0) return Promise.reject(new Error("disk went away")); return fill(t); };
  await assert.rejects(index.build(), /disk went away/);
  assert.equal(index.isReady, false);
  await assert.rejects(index.build(), /disk went away/, "not again at once");
  assert.equal(calls, 1);
  index._failed = Date.now() - 6000; // five seconds later
  await index.build();
  assert.equal(index.isReady, true);
  assert.equal(index.service("app.newsletter").length, 1);
});

test("refresh: one pass at a time, and what changed on disk comes in", async () => {
  const { root, index } = await built();
  const a = index.refresh(true);
  assert.equal(index.refresh(true), a, "the pass under way is shared");
  await a;
  writeFileSync(join(root, "config/packages/fresh.yaml"), "services:\n    app.fresh2:\n        class: App\\Service\\Newsletter\n");
  await index.refresh(true);
  assert.equal(index.service("app.fresh2").length, 1);
  assert.equal(await index.refresh(), undefined, "nothing to do within 3 s");
});

test("the usage scan is shared, kept until a file changes, and then reads only that file", async () => {
  const { root, index } = await built();
  const saved = platform.usages;
  const read = [];
  platform.usages = (idx, text, f) => { read.push(f.replace(root + "/", "")); return saved(idx, text, f); };
  try {
    const p = index.usages();
    assert.equal(index.usages(), p, "callers share the scan under way");
    const u = await p;
    const all = read.length;
    assert.ok(all > 5 && new Set(read).size === all, "each file once: " + all);
    assert.ok(u.list.some((x) => x.type === "template" && x.id === "home/index.html.twig"));
    assert.equal(u.of("template", "home/index.html.twig").length, u.list.filter((x) => x.type === "template" && x.id === "home/index.html.twig").length);
    // Kept: no time limit ends it (it was 10 s).
    index._usage.at -= 11000;
    assert.equal(await index.usages(), u);
    assert.equal(read.length, all);
    // A changed document: that file alone is read again.
    read.length = 0;
    const T = join(root, "templates/home/index.html.twig");
    index.setOpen(T, "{% include 'shop/cart/list.html.twig' %}\n");
    const u2 = await index.usages();
    assert.deepEqual(read, ["templates/home/index.html.twig"]);
    assert.deepEqual(u2.list.filter((x) => x.file === T).map((x) => x.id), ["shop/cart/list.html.twig"]);
    assert.equal(u2.list.length, u.list.length - u.list.filter((x) => x.file === T).length + 1);
    // A save somewhere: the files are looked at again, and only the changed one is read.
    read.length = 0;
    index.setOpen(T, null);
    await index.usages();
    read.length = 0;
    const other = join(root, "templates/base.html.twig");
    appendFileSync(other, "{# changed #}\n");
    index.usagesStale();
    await index.usages();
    assert.deepEqual(read, ["templates/base.html.twig"]);
    // A file saved in the editor (in any server of the folder) is read again alone, also a new one.
    read.length = 0;
    const fresh = join(root, "templates/fresh.html.twig");
    writeFileSync(fresh, "{% extends 'base.html.twig' %}\n");
    appendFileSync(other, "{# again #}\n");
    index.saved(fresh);
    index.saved(other);
    const u3 = await index.usages();
    assert.deepEqual(read.sort(), ["templates/base.html.twig", "templates/fresh.html.twig"]);
    assert.ok(u3.of("template", "base.html.twig").some((x) => x.file === fresh));
    index.saved(join(root, "vendor/acme/demo-bundle/src/Mailer/Mailer.php")); // outside the scan's folders
    await index.usages();
    assert.equal(read.length, 2);
    // New names in the index: every file may use them, so all are read again.
    read.length = 0;
    index.setOpen(join(root, SVC), readFileSync(join(root, SVC), "utf8") + "\n    app.new_name:\n        class: App\\Service\\Newsletter\n");
    await index.usages();
    assert.equal(read.length, all + 1, "every file, with the new template");
  } finally { platform.usages = saved; }
});

test("platform: a kind's number changes with its entries only; indexed config files join the usage scan when asked", async () => {
  const saved = { indexFile: platform.indexFile, usageIndexed: platform.usageIndexed, usages: platform.usages };
  platform.indexFile = (idx, f, text) => [...text.matchAll(/^    (app\.\w+):/gm)].map((m, i) => ({ kind: f.endsWith("services.yaml") ? "svc" : "other", name: m[1], line: i, character: 4, length: m[1].length }));
  platform.usageIndexed = (f) => f.endsWith("extra.yaml");
  platform.usages = (idx, text, f) => (f.endsWith(".yaml") ? [{ type: "word", id: "extra", line: 0, character: 0, length: 1 }] : []);
  try {
    const { root, index, file, text } = await built();
    const svc = index.platformGen("svc"), other = index.platformGen("other");
    assert.ok(svc > 0 && other > 0);
    index.setOpen(file, text + "\n    app.gen:\n        class: X\\Y\n");
    assert.ok(index.platformGen("svc") > svc, "the kind of the changed file");
    assert.equal(index.platformGen("other"), other, "no other kind");
    assert.equal(index.platformDefs("svc", "app.gen").length, 1);
    const u = await index.usages();
    assert.deepEqual(u.of("word", "extra").map((x) => x.file.replace(root + "/", "")), ["config/packages/extra.yaml"], "only the indexed file the platform asked for");
    await index.rebuildAll();
    assert.ok(index.platformGen("other") > other, "a new index: every kind");
  } finally { Object.assign(platform, saved); }
});

test("routing imports: the cap on files and prefixes is logged when it is reached", async () => {
  const root = fixtureRepo({ name: "symfony" });
  const logs = [];
  const index = new Index(root, (m) => logs.push(m));
  await index.build();
  assert.deepEqual(logs.filter((l) => /routing imports/.test(l)), []);
  const none = () => ({ mtime: 0, size: 0, defs: [], refs: [], plat: [] });
  for (let i = 0; i < 5100; i++) index._set(join(root, "config/routes/many/r" + i + ".yaml"), none());
  index._set(join(root, "config/routes/all.yaml"), Object.assign(none(), { defs: [{ type: "routeImport", id: "all", resource: "./many/", prefix: "", namePrefix: "", line: 0, character: 0 }] }));
  assert.ok(index.routeFiles.size > 5000);
  assert.equal(logs.filter((l) => /routing imports reach more than 5000/.test(l)).length, 1, logs.join("\n"));
  assert.equal(index.routeFiles.has(join(root, "config/routes/many/r17.yaml")), true);
});

test("the parse cache: a second index reads no file that did not change; the first build of a folder is shared", async () => {
  const root = fixtureRepo({ name: "symfony" });
  const cache = join(mkdtempSync(join(tmpdir(), "tabhan-cache-")), "index-test.json");
  const a = new Index(root);
  a.cacheFile = cache;
  await a.build();
  assert.ok(a.parsed > 10);
  assert.ok(existsSync(cache + ".lock"), "the first build holds the lock until the cache is written");
  writeFileSync(cache + ".lock", String(process.ppid)); // as if another process held it (a lock of one's own does not count)
  // A server starting meanwhile waits for the cache instead of parsing everything too.
  const waiting = new Index(root);
  waiting.cacheFile = cache;
  const w = waiting.build();
  await sleep(150);
  assert.equal(waiting.isReady, false);
  await a.saveCache();
  assert.ok(!existsSync(cache + ".lock"));
  await w;
  assert.equal(waiting.parsed, 0, "everything came from the cache");
  assert.equal(JSON.stringify(shape(waiting)), JSON.stringify(shape(a)));
  // A changed file is read again; the rest is not.
  const f = join(root, SVC);
  writeFileSync(f, readFileSync(f, "utf8") + "\n    app.cached:\n        class: App\\Service\\Newsletter\n");
  const c = new Index(root);
  c.cacheFile = cache;
  await c.build();
  assert.equal(c.parsed, 1);
  assert.equal(c.service("app.cached").length, 1);
  // A lock left by a process that is gone does not hold up a build.
  const cache2 = join(mkdtempSync(join(tmpdir(), "tabhan-cache-")), "index-test.json");
  writeFileSync(cache2 + ".lock", deadPid());
  const d = new Index(root);
  d.cacheFile = cache2;
  const t = Date.now();
  await d.build();
  assert.ok(Date.now() - t < 3000, "waited " + (Date.now() - t) + " ms for a dead process");
  // An open document's text is never kept as what its file holds.
  const svc = join(root, SVC);
  c.setOpen(svc, readFileSync(svc, "utf8") + "\n    app.unsaved:\n        class: App\\Service\\Newsletter\n");
  await c.rebuildAll(); // reads the open text while it builds
  assert.equal(c.files.get(svc).mtime, -1);
  assert.equal(c.service("app.unsaved").length, 1);
  await c.saveCache();
  const later = new Index(root);
  later.cacheFile = cache;
  await later.build();
  assert.equal(later.service("app.unsaved").length, 0, "the unsaved text did not reach the cache");
  assert.equal(later.service("app.cached").length, 1);
  // A broken cache is not used.
  writeFileSync(cache, "{ not json");
  const e = new Index(root);
  e.cacheFile = cache;
  await e.build();
  assert.ok(e.parsed > 10);
  assert.equal(e.service("app.newsletter").length, 1);
});

test("classes.json: a lock of a process that is gone does not delay it, and an unchanged list is not written again", async () => {
  const { index } = await built();
  const dir = mkdtempSync(join(tmpdir(), "tabhan-classes-"));
  writeFileSync(join(dir, "classes.lock"), deadPid()); // new, but nobody holds it (it delayed the list by 60 s)
  const t = Date.now();
  assert.equal(await classes.write(index, dir), true);
  assert.ok(Date.now() - t < 5000, "waited " + (Date.now() - t) + " ms");
  assert.ok(!existsSync(join(dir, "classes.lock")));
  const hash = readFileSync(join(dir, "classes.hash"), "utf8");
  assert.match(hash, /^[0-9a-f]{40}$/);
  const old = new Date(Date.now() - 100000);
  utimesSync(join(dir, "classes.json"), old, old);
  assert.equal(await classes.write(index, dir), false, "same list: compared by its hash");
  assert.equal(statSync(join(dir, "classes.json")).mtimeMs, old.getTime());
  // The list this server made answers whether a saved file is new (only then is it made again).
  assert.equal(classes.listed(index, join(index.root, "src/Service/Newsletter.php")), true);
  assert.equal(classes.listed(index, join(index.root, "src/Service/Renamed.php")), false);
  // A list another server made meanwhile, though it was the same, is taken as this one's.
  let lists = 0;
  const autoload = index.autoload;
  Object.defineProperty(index, "autoload", { get() { lists++; return autoload; }, configurable: true });
  const since = Date.now();
  await sleep(20);
  assert.equal(await classes.write(index, dir), false);
  const made = lists;
  assert.ok(made > 0);
  assert.equal(await classes.write(index, dir, since), false);
  assert.equal(lists, made, "not listed again");
  Object.defineProperty(index, "autoload", { value: autoload, writable: true, configurable: true });
  // A live process's lock is waited for.
  writeFileSync(join(dir, "classes.lock"), String(process.ppid));
  let done = false;
  const p = classes.write(index, dir).then(() => { done = true; });
  await sleep(500);
  assert.equal(done, false);
  writeFileSync(join(dir, "classes.lock"), deadPid());
  await p;
});

// ---- the servers ----

// A project whose index takes a while: the fixture plus large service files.
function slowProject(n = 12) {
  const root = fixtureRepo({ name: "symfony" });
  mkdirSync(join(root, "config/packages/gen"), { recursive: true });
  for (let i = 0; i < n; i++) {
    let text = "services:\n";
    for (let j = 0; j < 25000; j++) text += "    gen" + i + ".s" + j + ":\n        class: App\\Gen\\C" + j + "\n        arguments: ['@gen" + i + ".s" + (j + 1) + "']\n";
    writeFileSync(join(root, "config/packages/gen/g" + i + ".yaml"), text);
  }
  return root;
}

// An upstream language server for the proxy: FAKE_MODE ok | hang | crash | crashonce (FAKE_FLAG: a file
// that says it crashed once). It notes what it receives, with the time, in FAKE_LOG.
const FAKE = `
const fs = require("fs");
const mode = process.env.FAKE_MODE || "ok", logf = process.env.FAKE_LOG, flag = process.env.FAKE_FLAG;
let buf = Buffer.alloc(0);
const send = (m) => { const b = Buffer.from(JSON.stringify(Object.assign({ jsonrpc: "2.0" }, m))); process.stdout.write("Content-Length: " + b.length + "\\r\\n\\r\\n"); process.stdout.write(b); };
process.stdin.on("data", (c) => {
  buf = Buffer.concat([buf, c]);
  for (;;) {
    const end = buf.indexOf("\\r\\n\\r\\n"); if (end < 0) return;
    const len = Number(/Content-Length: (\\d+)/i.exec(buf.subarray(0, end).toString())[1]);
    if (buf.length < end + 4 + len) return;
    const m = JSON.parse(buf.subarray(end + 4, end + 4 + len).toString()); buf = buf.subarray(end + 4 + len);
    if (logf) fs.appendFileSync(logf, Date.now() + " " + m.method + (m.id !== undefined ? " #" + m.id : "") + "\\n");
    if (m.method === "exit") process.exit(0);
    if (m.id === undefined || !m.method) continue;
    if (m.method === "initialize") { send({ id: m.id, result: { capabilities: { hoverProvider: true } } }); continue; }
    const work = /hover|definition|references|documentSymbol/.test(m.method);
    if (work && mode === "hang") continue;
    if (work && (mode === "crash" || mode === "crashonce" && !fs.existsSync(flag))) { if (flag) fs.writeFileSync(flag, "1"); process.exit(3); }
    if (m.method === "textDocument/hover") send({ id: m.id, result: { contents: { kind: "markdown", value: "UP" } } });
    else if (work) send({ id: m.id, result: [] });
    else send({ id: m.id, result: null });
  }
});
process.stdin.on("end", () => process.exit(0));
`;
function phpProxy(root, mode) {
  const dir = mkdtempSync(join(tmpdir(), "tabhan-fake-"));
  writeFileSync(join(dir, "fake.js"), FAKE);
  const launch = runServerResolver(NAME + ".yaml", root);
  launch.args = launch.args.map((a) => (a === "yaml" ? "php" : a));
  launch.env = { ...launch.env, TABHAN_SYMFONY_UPSTREAM: JSON.stringify({ command: process.execPath, args: [join(dir, "fake.js")], env: {} }),
    FAKE_MODE: mode, FAKE_LOG: join(dir, "log"), FAKE_FLAG: join(dir, "flag") };
  const c = new Client(launch, root);
  c.fakeLog = () => { try { return readFileSync(join(dir, "log"), "utf8").trim().split("\n").map((l) => { const [t, ...r] = l.split(" "); return { t: +t, what: r.join(" ") }; }); } catch (e) { return []; } };
  return c;
}
// When the server said its index was built (ms), or 0.
function indexedAt(c) {
  if (!c.indexed) {
    c.indexed = { t: 0 };
    const look = () => { if (!c.indexed.t && /indexed \d+ config files/.test(c.stderr)) c.indexed.t = Date.now(); };
    c.proc.stderr.on("data", look);
    look();
  }
  return c.indexed.t;
}
const CTRL = "src/Controller/HomeController.php";
const timed = async (p) => { const t = Date.now(); try { return { result: await p, ms: Date.now() - t }; } catch (e) { return { error: e.message, ms: Date.now() - t }; } };

test("proxy: while the index builds, requests, changes and cancels go straight to the upstream server", async () => {
  const root = slowProject();
  const c = phpProxy(root, "ok");
  try {
    indexedAt(c);
    await c.initialize();
    const text = c.open(CTRL, "php");
    const plain = { textDocument: { uri: c.uri(CTRL) }, position: { line: 0, character: 2 } };
    const first = c.request("textDocument/hover", plain);
    c.send({ method: "textDocument/didChange", params: { textDocument: { uri: c.uri(CTRL), version: 2 }, contentChanges: [{ text }] } });
    c.send({ method: "$/cancelRequest", params: { id: 12345 } });
    const ours = timed(c.request("textDocument/hover", c.at(CTRL, "'app.newsletter'", 3)));
    assert.equal((await first).contents.value, "UP");
    assert.equal(indexedAt(c), 0, "answered before the index was built");
    const o = await ours;
    assert.ok(o.ms < 2000, "a request for one of ours waits a moment for the index, not for all of it: " + o.ms + " ms");
    await until(() => indexedAt(c), 60000);
    const log = c.fakeLog();
    for (const what of ["textDocument/didChange", "$/cancelRequest"]) {
      const got = log.find((l) => l.what === what);
      assert.ok(got && got.t < indexedAt(c), what + " reached the upstream server before the index was built");
    }
    const order = log.map((l) => l.what.replace(/ #\d+$/, "")).filter((w) => /didOpen|hover|didChange|cancel/.test(w));
    assert.deepEqual(order, ["textDocument/didOpen", "textDocument/hover", "textDocument/didChange", "$/cancelRequest", "textDocument/hover"], "in the order they came");
    const h = await c.request("textDocument/hover", c.at(CTRL, "'app.newsletter'", 3));
    assert.match(h.contents.value, /^UP\n\n---\n\n\*\*service\*\* `app\.newsletter`/, "with the index, ours joins the upstream's");
  } finally { c.kill(); }
});

test("proxy: an upstream server that never answers does not keep our answers back", async () => {
  const root = fixtureRepo({ name: "symfony" });
  const c = phpProxy(root, "hang");
  try {
    await c.initialize();
    c.open(CTRL, "php");
    await until(() => /indexed/.test(c.stderr));
    const d = await timed(c.request("textDocument/definition", c.at(CTRL, "'app.newsletter'", 3)));
    assert.equal(d.result.length, 1);
    assert.ok(d.ms < 1000, "our definition is the answer at once: " + d.ms + " ms");
    const h = await timed(c.request("textDocument/hover", c.at(CTRL, "'app.newsletter'", 3)));
    assert.match(h.result.contents.value, /^\*\*service\*\* `app\.newsletter`/);
    assert.ok(h.ms >= 2000 && h.ms < 4500, "our hover alone after the wait for the upstream's: " + h.ms + " ms");
    // Nothing of ours: the upstream has the time the editor gives it; its cancel is answered at once.
    const id = c.nextId;
    const plain = timed(c.request("textDocument/hover", { textDocument: { uri: c.uri(CTRL) }, position: { line: 0, character: 2 } }));
    await sleep(300);
    c.send({ method: "$/cancelRequest", params: { id } });
    const p = await plain;
    assert.equal(p.error, "cancelled");
    assert.ok(p.ms < 1500, p.ms + " ms");
    // A cancel of a request with an answer of ours gives that answer.
    const id2 = c.nextId;
    const mine = timed(c.request("textDocument/hover", c.at(CTRL, "'app.newsletter'", 3)));
    await sleep(300);
    c.send({ method: "$/cancelRequest", params: { id: id2 } });
    const m = await mine;
    assert.match(m.result.contents.value, /app\.newsletter/);
    assert.ok(m.ms < 1500, m.ms + " ms");
  } finally { c.kill(); }
});

test("proxy: an upstream server that ends is started again once; open requests are answered", async () => {
  const root = fixtureRepo({ name: "symfony" });
  const c = phpProxy(root, "crashonce");
  try {
    let exited = false;
    c.proc.on("exit", () => { exited = true; });
    await c.initialize();
    c.open(CTRL, "php");
    await until(() => /indexed/.test(c.stderr));
    const plain = { textDocument: { uri: c.uri(CTRL) }, position: { line: 0, character: 2 } };
    const other = timed(c.request("textDocument/documentSymbol", { textDocument: { uri: c.uri(CTRL) } }));
    const mine = timed(c.request("textDocument/hover", c.at(CTRL, "'app.newsletter'", 3)));
    const o = await other, m = await mine;
    assert.match(o.error, /is not running/, "a request the upstream held is answered with an error");
    assert.ok(o.ms < 2000, o.ms + " ms");
    assert.match(m.result.contents.value, /^\*\*service\*\* `app\.newsletter`/, "ours is answered with ours");
    await until(() => /ended \(code 3\): starting it again/.test(c.stderr));
    // The new one knows the session: initialize and the open documents were sent again.
    assert.equal((await c.request("textDocument/hover", plain)).contents.value, "UP");
    const log = c.fakeLog().map((l) => l.what.replace(/ #\d+$/, ""));
    assert.equal(log.filter((w) => w === "initialize").length, 2);
    assert.equal(log.filter((w) => w === "textDocument/didOpen").length, 2);
    assert.equal(exited, false);
  } finally { c.kill(); }
});

test("proxy: an upstream server that keeps ending leaves our own answers", async () => {
  const root = fixtureRepo({ name: "symfony" });
  const c = phpProxy(root, "crash");
  try {
    let exited = false;
    c.proc.on("exit", () => { exited = true; });
    await c.initialize();
    c.open(CTRL, "php");
    await until(() => /indexed/.test(c.stderr));
    const plain = { textDocument: { uri: c.uri(CTRL) }, position: { line: 0, character: 2 } };
    await timed(c.request("textDocument/hover", plain)); // ends it
    await until(() => /starting it again/.test(c.stderr));
    await timed(c.request("textDocument/hover", plain)); // and again
    await until(() => /ended again/.test(c.stderr));
    assert.equal(await c.request("textDocument/hover", plain), null);
    assert.match((await c.request("textDocument/hover", c.at(CTRL, "'app.newsletter'", 3))).contents.value, /^\*\*service\*\* `app\.newsletter`/);
    assert.equal((await c.request("textDocument/definition", c.at(CTRL, "'app.newsletter'", 3))).length, 1);
    assert.match((await timed(c.request("textDocument/documentSymbol", { textDocument: { uri: c.uri(CTRL) } }))).error, /is not running/);
    assert.equal(exited, false, "the proxy stays");
    // The editor's shutdown still ends it.
    assert.equal(await c.request("shutdown", null), null);
    c.send({ method: "exit" });
    await until(() => exited);
  } finally { c.kill(); }
});

test("php server: classes.json gains the class of a new file that is saved", async () => {
  const root = fixtureRepo({ name: "symfony" });
  const c = phpProxy(root, "ok");
  const list = () => { try { return readFileSync(join(root, STORAGE, "classes.json"), "utf8"); } catch (e) { return ""; } };
  try {
    await c.initialize();
    await until(() => list().includes("Newsletter"));
    writeFileSync(join(root, "src/Service/Brand.php"), "<?php\nnamespace App\\Service;\nclass Brand {}\n");
    c.open("src/Service/Brand.php", "php");
    c.send({ method: "textDocument/didSave", params: { textDocument: { uri: c.uri("src/Service/Brand.php") } } });
    await until(() => list().includes("Brand"), 15000);
    // A save of a file that is listed changes nothing: the folders are not listed for it.
    await sleep(2100); // a file is new for two seconds after the last listing
    const seen = [];
    const w = watch(join(root, STORAGE), (ev, name) => seen.push(String(name)));
    c.send({ method: "textDocument/didSave", params: { textDocument: { uri: c.uri("src/Service/Brand.php") } } });
    await sleep(2800);
    w.close();
    assert.ok(seen.includes("changed"), "the save was seen: " + seen.join(" "));
    assert.ok(!seen.includes("classes.lock"), "no listing was started: " + seen.join(" "));
  } finally { c.kill(); }
});

test("own servers: no request waits for the index or for Rebuild Index; a cancel is answered at once", async () => {
  const root = slowProject();
  const c = new Client(runServerResolver(NAME + ".yaml", root), root);
  try {
    indexedAt(c);
    await c.initialize();
    c.open(SVC, "yaml");
    // At most a moment's wait for the index, then the answer without it.
    const mine = await timed(c.request("textDocument/hover", c.at(SVC, "@app.newsletter", 3)));
    assert.equal(mine.result, null);
    assert.ok(mine.ms < 2000, mine.ms + " ms");
    assert.equal(indexedAt(c), 0, "answered before the index was built");
    // A cancelled request is answered at once.
    if (!indexedAt(c)) {
      const id = c.nextId;
      const p = timed(c.request("textDocument/hover", c.at(SVC, "@app.newsletter", 3)));
      c.send({ method: "$/cancelRequest", params: { id } });
      const r = await p;
      if (!indexedAt(c) || r.error) { assert.equal(r.error, "cancelled"); assert.ok(r.ms < 500, r.ms + " ms"); }
    }
    await until(() => indexedAt(c), 60000);
    const at = c.at(SVC, "@app.newsletter", 3);
    assert.match((await c.request("textDocument/hover", at)).contents.value, /app\.newsletter/);
    // Rebuild Index: answers come from the old index until the new one is there.
    await until(() => existsSync(join(root, STORAGE, "routes.json")));
    writeFileSync(join(root, STORAGE, "reindex"), "token-r");
    await until(() => { try { return readFileSync(join(root, STORAGE, "reindex.ack"), "utf8") === "token-r"; } catch (e) { return false; } });
    const during = await timed(c.request("textDocument/hover", at));
    assert.match(during.result.contents.value, /app\.newsletter/);
    assert.ok(during.ms < 1000, during.ms + " ms");
    assert.ok(!existsSync(join(root, STORAGE, "reindex.done")), "answered while the rebuild ran");
    await until(() => existsSync(join(root, STORAGE, "reindex.done")), 60000);
  } finally { c.kill(); }
});

test("servers of one folder: one writes the side files, another takes over when it is gone; a save reaches the others", async () => {
  const root = fixtureRepo({ name: "symfony" });
  const a = new Client(runServerResolver(NAME + ".yaml", root), root);
  const b = new Client(runServerResolver(NAME + ".xml", root), root);
  const stored = (n) => { try { return readFileSync(join(root, STORAGE, n), "utf8"); } catch (e) { return null; } };
  try {
    await a.initialize();
    await b.initialize();
    a.open(SVC, "yaml");
    const XML = "vendor/acme/demo-bundle/src/Resources/config/services.xml";
    b.open(XML, "xml");
    await until(() => stored("routes.json") && stored("writer"));
    const pids = [a.proc.pid, b.proc.pid];
    const writer = Number(stored("writer"));
    assert.ok(pids.includes(writer));
    // A file saved in the yaml server is seen by the xml server without a request waiting for it.
    const f = join(root, "config/packages/told.yaml");
    writeFileSync(f, "services:\n    app.told:\n        class: App\\Service\\Newsletter\n");
    a.open("config/packages/told.yaml", "yaml");
    a.send({ method: "textDocument/didSave", params: { textDocument: { uri: a.uri("config/packages/told.yaml") } } });
    b.open("config/packages/x.xml", "xml", '<container><services><service id="x" parent="app.told"/></services></container>\n');
    const at = { textDocument: { uri: b.uri("config/packages/x.xml") }, position: { line: 0, character: 50 } };
    await until(async () => (await b.request("textDocument/definition", at)).length === 1, 5000);
    // And the next save of the same file too.
    writeFileSync(f, "services:\n    app.told:\n        class: App\\Service\\Newsletter\n    app.told_again:\n        class: App\\Service\\Newsletter\n");
    a.send({ method: "textDocument/didSave", params: { textDocument: { uri: a.uri("config/packages/told.yaml") } } });
    b.open("config/packages/y.xml", "xml", '<container><services><service id="y" parent="app.told_again"/></services></container>\n');
    const at2 = { textDocument: { uri: b.uri("config/packages/y.xml") }, position: { line: 0, character: 50 } };
    const t2 = Date.now();
    await until(async () => (await b.request("textDocument/definition", at2)).length === 1, 5000);
    assert.ok(Date.now() - t2 < 2500, "told at once, not found by the look at the files every 3 s: " + (Date.now() - t2) + " ms");
    // The writer goes away: the other one writes from then on.
    const [gone, left] = writer === pids[0] ? [a, b] : [b, a];
    gone.proc.kill("SIGKILL");
    await sleep(200);
    mkdirSync(join(root, "config/routes"));
    writeFileSync(join(root, "config/routes/late.yaml"), "late_route:\n    path: /late\n");
    left.open("config/routes/late.yaml", left === a ? "yaml" : "xml");
    left.send({ method: "textDocument/didSave", params: { textDocument: { uri: left.uri("config/routes/late.yaml") } } });
    await until(() => (stored("routes.json") || "").includes("late_route"), 10000);
    assert.equal(Number(stored("writer")), left.proc.pid);
  } finally { a.kill(); b.kill(); }
});
