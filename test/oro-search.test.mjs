// Go to Oro Definition, run against a stand-in for Mayoi (test/mayoi.mjs): the type box comes
// first, each type reads its own index file, and the large lists come ready-made.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tempDir, fixtureRepo } from "./helpers.mjs";
import { canRun, load, mayoi } from "./mayoi.mjs";
import { PREFIX } from "../plugin/id.mjs";

const opts = { skip: canRun ? false : "this node cannot run .ts files" };
if (canRun) await load(new URL("../plugin/oro.ts", import.meta.url).href);
const search = () => mayoi.run(PREFIX + ".goToOroSymbol");
const readsOf = (name) => mayoi.reads.filter((p) => p.endsWith("/" + name)).length;
const choose = (label) => (items) => items.findIndex((i) => i.label === label);
const row = (items, label) => items.find((i) => i.label === label);

test("the one search command is there; the ones it replaces are gone", opts, () => {
  assert.ok(mayoi.has(PREFIX + ".goToOroSymbol") && mayoi.has(PREFIX + ".rebuildIndex") && mayoi.has(PREFIX + ".installServers"));
  for (const id of ["openFile", "refreshFiles", "goToRoute", "goToClass", "goToTemplate", "goToBundle"]) assert.ok(!mayoi.has(PREFIX + "." + id), id);
});

test("the type box shows before anything is read; a type reads only its file", opts, async () => {
  const root = fixtureRepo({ name: "oro" });
  mayoi.reset(root);
  let touched = -1;
  mayoi.answers.push((items) => { touched = mayoi.reads.filter((f) => !f.endsWith("/.mayoi/settings.json")).length; return choose("datagrid")(items); });
  mayoi.answers.push(() => 0);
  await search();
  assert.deepEqual(mayoi.failures, []);
  assert.equal(touched, 0, "no index file read before the first box");
  const types = mayoi.picks[0].items;
  assert.deepEqual(types.map((t) => t.label), ["All types", "ACL", "JS module", "action group", "bundle", "datagrid", "menu", "operation", "route",
    "template", "workflow", "PHP class", "translation", "File (incl. vendor)"]);
  assert.equal(row(types, "datagrid").description, "", "no counts before the first read");
  assert.deepEqual(mayoi.progress, ["Indexing the project…"], "the index is built once the type needs it");
  const grids = mayoi.picks[1].items;
  assert.ok(grids.length > 0 && grids.every((g) => g.description === "datagrid"));
  assert.equal(mayoi.picks[1].placeholder, "Go to a datagrid by name");
  assert.equal(mayoi.opened.length, 1);
  assert.match(mayoi.opened[0].path, /datagrids\.yml$/);
  assert.ok(mayoi.opened[0].line >= 1);
  assert.equal(readsOf("oro.json"), 1);
  assert.equal(readsOf("routes.json") + readsOf("templates.json") + readsOf("bundles.json") + readsOf("classes.items.json") + readsOf("translations.items.json"), 0);

  // Next time: the last choice is first, with the counts of the file that was read.
  mayoi.answers.push(choose("route"), () => 0);
  await search();
  const again = mayoi.picks[2].items;
  assert.equal(again[0].label, "datagrid");
  assert.equal(again[0].description, String(grids.length));
  assert.equal(row(again, "route").description, "");
  assert.equal(row(again, "All types").description, "", "not every list was read yet");
  assert.equal(readsOf("routes.json"), 1);
  assert.equal(readsOf("oro.json"), 1, "not read for a route");
  assert.ok(mayoi.picks[3].items.every((r) => /^route /.test(r.description)));

  // All types reads the four lists, each once while it does not change.
  mayoi.answers.push(choose("All types"), () => undefined);
  await search();
  const all = mayoi.picks[5].items;
  assert.deepEqual([readsOf("oro.json"), readsOf("routes.json"), readsOf("bundles.json"), readsOf("templates.json")], [1, 1, 1, 1]);
  assert.ok(all.some((i) => i.description === "bundle") && all.some((i) => i.description === "template") && all.some((i) => i.description === "datagrid"));
  mayoi.answers.push(() => undefined);
  await search();
  assert.equal(row(mayoi.picks[6].items, "All types").description, String(all.length));
  assert.equal(mayoi.progress.length, 1, "one build in all");
});

test("translation and PHP class come as the servers' ready-made items; File runs Open File", opts, async () => {
  const root = fixtureRepo({ name: "oro" });
  mayoi.reset(root);
  mayoi.answers.push(choose("translation"), choose("acme.trans.nested.label"));
  await search();
  assert.deepEqual(mayoi.failures, []);
  const tr = mayoi.picks[1].items;
  assert.deepEqual(Object.keys(tr[0]), ["label", "description", "detail"]);
  assert.equal(row(tr, "acme.trans.nested.label").description, "[en messages] Nested label");
  assert.deepEqual(mayoi.opened, [{ path: "src/Acme/TransBundle/Resources/translations/messages.en.yml", line: 4 }]);
  assert.equal(readsOf("translations.items.json"), 1);
  assert.equal(readsOf("translations.json") + readsOf("oro.json"), 0);
  assert.ok(mayoi.logs.some((l) => /^Go to Oro Definition: \d+ translations; list \d+ ms, hand-off \d+ ms; \d+ ms$/.test(l)), mayoi.logs.join("\n"));

  mayoi.answers.push(choose("PHP class"), (items) => items.findIndex((i) => /\\AcmeTransBundle$/.test(i.label)));
  await search();
  assert.equal(mayoi.picks[2].items[0].label, "translation", "the last choice first");
  assert.equal(mayoi.picks[3].placeholder, "Go to a PHP class by name or namespace");
  assert.match(mayoi.opened[1].path, /AcmeTransBundle\.php$/);
  assert.equal(mayoi.revealed.length, 1);
  assert.equal(readsOf("classes.items.json"), 1);

  mayoi.answers.push(choose("File (incl. vendor)"), choose("composer.json"));
  await search();
  assert.equal(mayoi.picks[5].placeholder, "Open a file, vendor included");
  assert.deepEqual(mayoi.opened[2], { path: "composer.json", line: undefined });
  assert.deepEqual(mayoi.failures, []);
});

test("Esc at the type box does nothing more", opts, async () => {
  mayoi.reset(fixtureRepo({ name: "oro" }));
  mayoi.answers.push(() => undefined);
  await search();
  // Only whose folder it is was asked (the settings file and the detection); no index file.
  assert.equal(mayoi.reads.filter((f) => !f.endsWith("/.mayoi/settings.json")).length, 0);
  assert.equal(mayoi.storageWrites, 0);
});

test("the search key: a folder that is not Oro's gets the JavaScript plugin's search; handed a command, never hands it on", opts, async () => {
  const { commands } = await import("./mayoi.mjs");
  const got = [];
  const sibling = commands.register("tabhan-typescript.goToDefinition", (arg) => { got.push(arg); return true; });
  try {
    mayoi.reset(tempDir("tabhan-js-"));
    await search();
    assert.deepEqual(got, ["handoff"]);
    assert.equal(mayoi.picks.length + mayoi.notes.length + mayoi.storageWrites, 0);
    assert.equal(await mayoi.run("tabhan-oro.goToOroSymbol", "handoff"), false);
    assert.deepEqual(got, ["handoff"]);
    mayoi.reset(fixtureRepo({ name: "oro" }));
    mayoi.answers.push(() => undefined);
    await search();
    assert.deepEqual(got, ["handoff"], "an Oro project keeps it");
    assert.equal(mayoi.picks.length, 1);
  } finally { sibling.dispose(); }
  mayoi.reset(tempDir("tabhan-js-"));
  await search(); // no other plugin: it says why
  assert.equal(mayoi.picks.length, 0);
  assert.match(mayoi.notes.join(), /needs a Symfony project/);
});
