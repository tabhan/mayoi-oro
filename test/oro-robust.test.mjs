// Speed and robustness of the Oro modules: no file is read for a references request, the
// side files are made only when what they hold changed, and no line makes a scan run for seconds.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs, { mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fixtureRepo, tempDir } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const platform = require("../src/server/platform.js");
const trans = require("../src/server/translations.js");
const sysconfig = require("../src/server/sysconfig.js");
const symbols = require("../src/server/symbols.js");
const tags = require("../src/server/tags.js");
const entities = require("../src/server/entities.js");
const { MAX_SIZE } = require("../src/server/files.js");

const B = "src/Acme/TransBundle/";
const MSG = B + "Resources/translations/messages.en.yml", GRID = B + "Resources/config/oro/datagrids.yml";
const SYS = "src/Acme/ConfigBundle/Resources/config/oro/system_configuration.yml", SERVICES = "src/Acme/ConfigBundle/Resources/config/services.yml";
const ACLS = "src/Acme/AclBundle/Resources/config/oro/acls.yml";
let root, index;
const ms = (fn) => { const t = process.hrtime.bigint(); fn(); return Number(process.hrtime.bigint() - t) / 1e6; };
const rel = (list) => list.map((p) => p.file.replace(root + "/", "") + ":" + (p.line + 1)).sort();

before(async () => {
  root = fixtureRepo({ name: "oro" });
  index = new Index(root);
  await index.build();
});

test("no line makes an Oro scan run for seconds", () => {
  const N = 80000, LIMIT = 1000;
  const known = { _platform: new Map([["trans", new Map()], ["config.field", new Map()]]), platformDefs: () => [], service: () => [], param: () => [], route: () => [] };
  const dir = tempDir("tabhan-doc-");
  writeFileSync(join(dir, "Open.php"), "<?php\n" + "/** x\n".repeat(N) + "class Open {}\n");
  const cases = {
    "translation usages: a string of a. that never closes (27 s at this size)": () => trans.usages(known, "x = '" + "a.".repeat(N) + "\n", "a.php"),
    "translation key: a long string": () => trans.isKey("a.".repeat(N) + "!"),
    "translation uses in config: a long line": () => trans.configUses(known, "label: " + "a.b ".repeat(N) + "\n", "/p/services.yml"),
    "translation target: a line of blanks in trans tags": () => trans.target("twig", "{% trans %}" + " ".repeat(N) + "x", { line: 0, character: 20 }, "/p/a.twig", known, null),
    "configuration uses in config: tokens on one line": () => sysconfig.configUses(known, "a: " + "oro_a.b ".repeat(N) + "\n", "/p/services.yml"),
    "doc comment of a class: comments that never end": () => tags.docOf(join(dir, "Open.php"), "Open"),
  };
  for (const [name, fn] of Object.entries(cases)) {
    const t = ms(fn);
    assert.ok(t < LIMIT, name + " took " + Math.round(t) + " ms");
  }
});

test("translation keys: the checks in steps accept what the pattern accepted", () => {
  for (const s of ["a.b", "oro.user.label", "a-b.c_d", "a..b", "1.2"]) assert.equal(trans.isKey(s), true, s);
  for (const s of ["ab", "a.", ".a", "a.b.", "a b.c", "a.b!", "-a.b", ""]) assert.equal(trans.isKey(s), false, s);
  const some = { _platform: new Map([["trans", new Map()]]), platformDefs: (k, n) => (n === "acme.trans.a" || n === "acme.trans.b-c" ? [{}] : []) };
  assert.deepEqual(trans.usages(some, "$a = 'acme.trans.a'; $b = \"acme.trans.b-c\"; $c = 'acme.trans.'; $d = 'acme';\n", "a.php").map((u) => [u.id, u.character]),
    [["acme.trans.a", 6], ["acme.trans.b-c", 27]]);
  // Bare keys in config values: whole tokens only, a sentence's dot left out, no comments.
  const text = "label: acme.trans.a\ntitle: 'acme.trans.b-c.'\nx: acme.trans.a.more\ny: pre-acme.trans.a\n  # z: acme.trans.a\nz: [acme.trans.a, acme.trans.b-c]\n";
  assert.deepEqual(trans.configUses(some, text, "/p/x.yml").map((u) => u.line + ":" + u.character + " " + u.id),
    ["0:7 acme.trans.a", "1:8 acme.trans.b-c", "5:4 acme.trans.a", "5:18 acme.trans.b-c"]);
});

test("references of a translation key or a configuration field read no file once the usages are there", async () => {
  await index.usages();
  const reads = [];
  const saved = { readFile: fs.promises.readFile, readFileSync: fs.readFileSync };
  fs.promises.readFile = (...a) => { reads.push(a[0]); return saved.readFile(...a); };
  fs.readFileSync = (...a) => { reads.push(a[0]); return saved.readFileSync(...a); };
  let t, c;
  try {
    t = await platform.references(index, { kind: "trans", name: "acme.trans.dotted.label" });
    c = await platform.references(index, { kind: "config", name: "acme_config.enabled" });
  } finally { fs.promises.readFile = saved.readFile; fs.readFileSync = saved.readFileSync; }
  assert.deepEqual(reads, [], "it read about 4,000 config files of a project for each request");
  assert.ok(rel(t).includes(GRID + ":" + (readFileSync(join(root, GRID), "utf8").split("\n").findIndex((l) => l.includes("acme.trans.dotted.label")) + 1)), rel(t).join("\n"));
  assert.ok(rel(t).some((p) => p.startsWith(B + "Resources/translations/")));
  assert.ok(rel(c).includes(SERVICES + ":5") && rel(c).includes(SYS + ":10"), rel(c).join("\n"));
  // A config file that changes is read again alone, and the answer follows it.
  const f = join(root, SERVICES), text = readFileSync(f, "utf8");
  index.setOpen(f, text + "\n    acme_config.more:\n        class: Acme\\X\n        arguments: [acme_config.enabled, acme.trans.dotted.label]\n");
  const line = text.split("\n").length + 3;
  assert.ok(rel(await platform.references(index, { kind: "config", name: "acme_config.enabled" })).includes(SERVICES + ":" + line));
  assert.ok(rel(await platform.references(index, { kind: "trans", name: "acme.trans.dotted.label" })).includes(SERVICES + ":" + line));
  index.setOpen(f, null);
});

test("an entity's ACL resources follow a change of acls.yml", () => {
  const CLS = "Oro\\Bundle\\UserBundle\\Entity\\User";
  const acl = () => entities.places(index, CLS).filter((p) => p.what === "ACL").map((p) => p.owner).sort();
  const first = acl();
  assert.ok(first.includes("acme_acl_view"));
  const f = join(root, ACLS), text = readFileSync(f, "utf8");
  index.setOpen(f, text + "\n    acme_acl_added:\n        type: entity\n        class: " + CLS + "\n        permission: EDIT\n");
  assert.deepEqual(acl(), first.concat("acme_acl_added").sort(), "the list made before the change is not used again");
  index.setOpen(f, text);
  assert.deepEqual(acl(), first);
});

test("oro.json and the translation lists are written without blocking, and only when what they hold changed", async () => {
  const dir = tempDir("tabhan-side-");
  const NAMES = ["oro.json", "translations.json", "translations.items.json"];
  const p = symbols.afterIndex(index, dir, false);
  assert.ok(p instanceof Promise);
  await p;
  for (const n of NAMES) assert.ok(JSON.parse(readFileSync(join(dir, n), "utf8")).length > 0, n);
  // A whole second: utimes takes seconds as a float, so other times come back a fraction of a millisecond early.
  const old = new Date((Math.floor(Date.now() / 1000) - 100) * 1000);
  const age = () => { for (const n of NAMES) utimesSync(join(dir, n), old, old); };
  const fresh = () => NAMES.filter((n) => statSync(join(dir, n)).mtimeMs !== old.getTime());
  // Nothing changed: nothing is made or written (it made 2 MB of JSON after every edit).
  age();
  let made = 0;
  const list = trans.list;
  trans.list = (...a) => { made++; return list(...a); };
  try {
    await symbols.afterIndex(index, dir, false);
    assert.deepEqual(fresh(), []);
    assert.equal(made, 0);
    // A service file changes: neither list is made again.
    const svc = join(root, SERVICES);
    index.setOpen(svc, readFileSync(svc, "utf8") + "\n# edit\n");
    await symbols.afterIndex(index, dir, false);
    assert.equal(made, 0);
    assert.deepEqual(fresh(), []);
    index.setOpen(svc, null);
    // A translation changes: the translation lists only.
    const f = join(root, MSG);
    index.setOpen(f, readFileSync(f, "utf8") + "\nacme.trans.brand_new: New\n");
    await symbols.afterIndex(index, dir, false);
    assert.equal(made, 1);
    assert.deepEqual(fresh(), ["translations.json", "translations.items.json"]);
    assert.ok(readFileSync(join(dir, "translations.json"), "utf8").includes("acme.trans.brand_new"));
    // A datagrid changes: oro.json only.
    age();
    const g = join(root, GRID);
    index.setOpen(g, readFileSync(g, "utf8").replace(/^datagrids:\n/m, "datagrids:\n    brand-new-grid:\n        source: { type: orm }\n"));
    await symbols.afterIndex(index, dir, false);
    assert.deepEqual(fresh(), ["oro.json"]);
    assert.ok(readFileSync(join(dir, "oro.json"), "utf8").includes("brand-new-grid"));
    // Rebuild Index (force): everything, also what did not change.
    age();
    await symbols.afterIndex(index, dir, true);
    assert.deepEqual(fresh(), NAMES);
    index.setOpen(f, null);
    index.setOpen(g, null);
  } finally { trans.list = list; }
});

test("class files over the size cap are not read for a hover", () => {
  const dir = tempDir("tabhan-big-");
  writeFileSync(join(dir, "Big.php"), "<?php\n/**\n * A big class.\n */\nclass Big {}\n" + "/".repeat(MAX_SIZE));
  writeFileSync(join(dir, "Small.php"), "<?php\n/**\n * A small class.\n *\n * More.\n */\n#[Attr]\nfinal class Small {}\n");
  assert.equal(tags.docOf(join(dir, "Big.php"), "Big"), "");
  assert.equal(tags.docOf(join(dir, "Small.php"), "Small"), "A small class.");
  assert.equal(tags.docOf(join(dir, "Small.php"), "Other"), "");
  writeFileSync(join(dir, "Far.php"), "<?php\n/** Not the class's. */\nfunction f() {}\n\nclass Far {}\n");
  assert.equal(tags.docOf(join(dir, "Far.php"), "Far"), "", "a comment of something else above");
});
