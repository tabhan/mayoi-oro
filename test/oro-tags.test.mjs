// Oro DI-tagged names (src/server/tags.js) and the Go to Oro Definition command
// (src/server/symbols.js, plugin/oro.ts). Fixtures: test/fixtures/oro/src/Acme/TagBundle.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fixtureRepo, repo, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");

const T = "src/Acme/TagBundle";
const SERVICES = T + "/Resources/config/services.yml";
const ACTIONS = T + "/Resources/config/oro/actions.yml";
const PROCESSES = T + "/Resources/config/oro/processes.yml";
const GRIDS = T + "/Resources/config/oro/datagrids.yml";
const LAYOUT = T + "/Resources/views/layouts/default/tag.yml";
const CALL = T + "/Action/AcmeCall.php:12";
const EQUAL = T + "/Condition/AcmeEqual.php:9";

let index, root, yaml;
const def = async (rel, needle, off, n) => places(root, await yaml.request("textDocument/definition", yaml.at(rel, needle, off, n))).sort();
const refs = async (rel, needle, off, n) => places(root, await yaml.request("textDocument/references",
  { ...yaml.at(rel, needle, off, n), context: { includeDeclaration: true } })).sort();
const hover = async (rel, needle, off, n) => ((await yaml.request("textDocument/hover", yaml.at(rel, needle, off, n))) || { contents: { value: "" } }).contents.value;

before(async () => {
  root = fixtureRepo({ name: "oro" });
  index = new Index(root);
  await index.build();
  yaml = new Client(runServerResolver("tabhan-oro.yaml", root), root);
  await yaml.initialize();
  for (const f of [SERVICES, ACTIONS, PROCESSES, GRIDS, LAYOUT]) yaml.open(f, "yaml");
});

after(() => yaml && yaml.kill());

test("tags: aliases and types of tagged services are indexed, in every way a tag is written", () => {
  const where = (kind, name) => index.platformDefs(kind, name).map((d) => d.file.replace(root + "/", "") + ":" + (d.line + 1) + " " + d.service);
  assert.deepEqual(where("tag.action", "acme_call"), [SERVICES + ":5 acme_tag.action.call"]);
  // alias: a|b registers both names; each keeps its own place on the line.
  assert.deepEqual(where("tag.action", "acme_invoke"), [SERVICES + ":5 acme_tag.action.call"]);
  const line = readFileSync(join(root, SERVICES), "utf8").split("\n")[4];
  const d = index.platformDefs("tag.action", "acme_invoke")[0];
  assert.equal(line.slice(d.character, d.character + d.length), "acme_invoke");
  // - name: / alias: on separate lines, and tags: [{...}] with quotes.
  assert.deepEqual(where("tag.action", "acme_both"), [SERVICES + ":11 acme_tag.action.both"]);
  assert.deepEqual(where("tag.condition", "acme_eq"), [SERVICES + ":15 acme_tag.condition.equal"]);
  assert.deepEqual(where("tag.condition", "acme_equal"), [SERVICES + ":15 acme_tag.condition.equal"]);
  assert.deepEqual(where("tag.condition", "acme_both"), [SERVICES + ":25 acme_tag.condition.both"]);
  // The alias of another tag is not a condition.
  assert.deepEqual(where("tag.condition", "acme_not_a_condition"), []);
  assert.deepEqual(where("tag.datasource", "acme_source"), [SERVICES + ":35 acme_tag.grid.source"]);
  assert.deepEqual(where("tag.filter", "acme_string").length + where("tag.search_filter", "acme_string").length, 2);
  for (const k of ["property:acme_prop", "grid_action:acme_nav", "mass_action:acme_mass"]) assert.equal(where("tag." + k.split(":")[0], k.split(":")[1]).length, 1, k);
});

test("tags: '@name' keys are indexed as uses, except in layout updates", () => {
  const uses = index.platformDefs("tag.use", "acme_call").map((u) => u.file.replace(root + "/", "") + ":" + (u.line + 1) + ":" + u.character).sort();
  assert.deepEqual(uses, [ACTIONS + ":23:15", ACTIONS + ":9:15", PROCESSES + ":9:19"]);
  assert.equal(index.platformDefs("tag.use", "acme_eq").length, 2);
});

test("tags: an action or condition key opens the class of the tagged service", async () => {
  assert.deepEqual(await def(ACTIONS, "'@acme_call'", 3), [CALL]);
  assert.deepEqual(await def(ACTIONS, "\"@acme_call\"", 3), [CALL]);
  assert.deepEqual(await def(ACTIONS, "'@acme_invoke'", 3), [CALL]);
  // The class comes from the parent service.
  assert.deepEqual(await def(ACTIONS, "'@acme_equal'", 3), [EQUAL]);
  // In an inline map.
  assert.deepEqual(await def(ACTIONS, "'@acme_eq'", 3), [EQUAL]);
  // processes.yml
  assert.deepEqual(await def(PROCESSES, "'@acme_eq'", 3), [EQUAL]);
  assert.deepEqual(await def(PROCESSES, "'@acme_call'", 3), [CALL]);
  // A class that is not found: the tag.
  assert.deepEqual(await def(ACTIONS, "'@acme_missing'", 3), [SERVICES + ":30"]);
  // Unknown names and layout actions stay unresolved.
  assert.deepEqual(await def(ACTIONS, "'@acme_tree'", 3), []);
  assert.deepEqual(await def(LAYOUT, "'@acme_call'", 3), []);
  // A value is not a key.
  assert.deepEqual(await def(ACTIONS, "method: run", 9), []);
});

test("tags: a name that is both an action and a condition follows the section it is in", async () => {
  const action = [T + "/Action/AcmeBoth.php:5"], condition = [T + "/Condition/AcmeBoth.php:5"];
  assert.deepEqual(await def(ACTIONS, "'@acme_both'", 3, 0), condition); // under preconditions > '@and'
  assert.deepEqual(await def(ACTIONS, "'@acme_both'", 3, 1), action); // under actions
  assert.deepEqual(await def(ACTIONS, "'@acme_both'", 3, 2), condition); // { conditions: { '@acme_both': ... } } in an action
  assert.match(await hover(ACTIONS, "'@acme_both'", 3, 0), /^\*\*condition\*\* `@acme_both`/);
  assert.match(await hover(ACTIONS, "'@acme_both'", 3, 1), /^\*\*action\*\* `@acme_both`/);
});

test("tags: hover shows the alias, the class, the service and the class's doc comment", async () => {
  const h = await hover(ACTIONS, "'@acme_call'", 3);
  assert.match(h, /^\*\*action\*\* `@acme_call`/);
  assert.ok(h.includes("`Acme\\TagBundle\\Action\\AcmeCall`") && h.includes("service `acme_tag.action.call`") && h.includes(SERVICES + ":5"), h);
  assert.ok(h.endsWith("Calls a method of the Acme service and stores its result."), h);
  const c = await hover(ACTIONS, "'@acme_equal'", 3);
  assert.match(c, /^\*\*condition\*\* `@acme_equal`/);
  assert.ok(c.endsWith("Checks that two Acme values are equal."), c);
});

test("tags: references list the tag and the keys; F12 on a tag's alias lists them too", async () => {
  const uses = [ACTIONS + ":23", ACTIONS + ":9", PROCESSES + ":9", SERVICES + ":5"].sort();
  assert.deepEqual(await refs(ACTIONS, "'@acme_call'", 3), uses);
  assert.deepEqual(await def(SERVICES, "acme_call|acme_invoke", 2), uses);
  assert.deepEqual(await def(SERVICES, "acme_call|acme_invoke", 12), [ACTIONS + ":15", SERVICES + ":5"]);
  // Other aliases in a service file keep their meaning.
  assert.deepEqual(await def(SERVICES, "acme_not_a_condition", 2), []);
});

test("tags: datagrid type names open the class of the tagged service", async () => {
  const g = (c) => [T + "/Grid/" + c + ".php:5"];
  assert.deepEqual(await def(GRIDS, "type: acme_source", 8), g("AcmeSource"));
  assert.deepEqual(await def(GRIDS, "source: { type: search }", 18), g("AcmeSource"));
  assert.deepEqual(await def(GRIDS, "type: acme_prop", 8, 0), g("AcmeProperty")); // columns.name.type
  assert.deepEqual(await def(GRIDS, "type: acme_prop", 8, 1), g("AcmeProperty")); // columns.label: { type: ... }
  assert.deepEqual(await def(GRIDS, "type: acme_prop", 8, 2), g("AcmeProperty")); // properties.link.type
  assert.deepEqual(await def(GRIDS, "type: acme_nav", 8), g("AcmeGridAction"));
  assert.deepEqual(await def(GRIDS, "type: acme_mass", 8), g("AcmeMassAction"));
  // Filters: the ORM filter, or the search filter in a grid of the search datasource.
  assert.deepEqual(await def(GRIDS, "type: acme_string", 8, 0), g("AcmeFilter"));
  assert.deepEqual(await def(GRIDS, "type: 'acme_string'", 9), g("AcmeFilter"));
  assert.deepEqual(await def(GRIDS, "type: acme_string", 8, 1), g("AcmeSearchFilter"));
  assert.match(await hover(GRIDS, "type: acme_string", 8, 1), /^\*\*search datagrid filter\*\* `acme_string`\n- `Acme\\TagBundle\\Grid\\AcmeSearchFilter`/);
  assert.match(await hover(GRIDS, "type: acme_source", 8), /^\*\*datagrid datasource\*\* `acme_source`/);
  // Not a type of a tagged service, another key, or a type elsewhere in the grid.
  assert.deepEqual(await def(GRIDS, "type: acme_unknown", 8), []);
  assert.deepEqual(await def(GRIDS, "frontend_type: html", 16), []);
  assert.deepEqual(await def(GRIDS, "type: acme_prop", 8, 3), []); // options.type
  assert.deepEqual(await def(GRIDS, "type: acme_source", 2), []); // on the key
});

// ---- Go to Oro Definition ----
test("oro.json: the definitions for Go to Oro Definition, sorted by name", () => {
  const symbols = require("../src/server/symbols.js");
  const list = symbols.list(index);
  const find = (type, name) => list.filter((s) => s.type === type && s.name === name).map((s) => s.file + ":" + (s.line + 1));
  assert.deepEqual(find("operation", "acme_tag_op"), [ACTIONS + ":2"]);
  assert.deepEqual(find("action group", "acme_tag_group"), [ACTIONS + ":19"]);
  assert.deepEqual(find("datagrid", "acme-tag-grid"), [GRIDS + ":2"]);
  assert.deepEqual([...new Set(list.map((s) => s.type))].sort(), ["ACL", "JS module", "action group", "datagrid", "menu", "operation", "workflow"]);
  // JS modules: each public js file by module name, and exact jsmodules.yml aliases with their file.
  const SLIDER = "src/Acme/ThemeBundle/Resources/public/js/lib/slider.js:1";
  assert.deepEqual(find("JS module", "acmetheme/js/lib/slider"), [SLIDER]);
  assert.deepEqual(find("JS module", "acme-slider"), [SLIDER]);
  assert.deepEqual(find("JS module", "acme-lib"), []); // a prefix alias names a folder
  assert.deepEqual(Object.keys(list[0]), ["type", "name", "file", "line"]);
  assert.deepEqual(list.map((s) => s.name), list.map((s) => s.name).sort());
  // Written once per content.
  const dir = mkdtempSync(join(tmpdir(), "tabhan-oro-json-"));
  const state = { text: "" };
  assert.equal(symbols.write(index, dir, state), true);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "oro.json"), "utf8")), list);
  assert.equal(symbols.write(index, dir, state), false);
});

test("oro.json: the server writes it to the storage folder, next to routes.json", async () => {
  const file = join(root, ".mayoi/tabhan-oro/oro.json");
  for (let i = 0; i < 60 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 100));
  const list = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(list.find((s) => s.name === "acme_tag_op"), { type: "operation", name: "acme_tag_op", file: ACTIONS, line: 1 });
  assert.ok(list.some((s) => s.type === "workflow") && list.some((s) => s.type === "ACL") && list.some((s) => s.type === "datagrid"));
  assert.ok(existsSync(join(root, ".mayoi/tabhan-oro/routes.json")));
});

test("manifest: Go to Oro Definition command, shortcut and entry file", () => {
  const manifest = JSON.parse(readFileSync(join(repo, "plugin.json"), "utf8"));
  const id = manifest.name + ".goToOroSymbol";
  assert.deepEqual(manifest.contributes.commands.find((c) => c.id === id), { id, title: "Go to Oro Definition", "title:zh-Hans": "跳转到 Oro 定义" });
  assert.deepEqual(manifest.contributes.keybindings.filter((k) => k.command === id), [{ key: "ctrl+;", mac: "cmd+;", command: id }]);
  for (const f of ["key", "mac"]) {
    const keys = manifest.contributes.keybindings.map((k) => k[f]);
    assert.equal(new Set(keys).size, keys.length, "each shortcut once");
  }
  // The entry file registers the command and loads the Symfony and PHP commands.
  assert.equal(manifest.main, "plugin/oro.ts");
  const src = readFileSync(join(repo, manifest.main), "utf8");
  assert.match(src, /^import \{ goToBundleCommand, goToClass, goToClassCommand, goToRouteCommand, goToTemplateCommand, indexFiles, largeItems, serverLanguages, storageDir \} from "\.\/symfony\.ts";$/m);
  assert.match(src, /commands\.register\(PREFIX \+ "\.goToOroSymbol"/);
  assert.match(src, /await openFile\(\)/);
  // The first box shows before anything is read: no index file is named before window.pick.
  const body = src.slice(src.indexOf('commands.register(PREFIX + ".goToOroSymbol"'));
  assert.ok(body.indexOf("window.pick(typeChoices(") > 0);
  assert.ok(body.indexOf("window.pick(typeChoices(") < body.search(/indexFiles|largeItems|goToClass\(|openFile\(/), "the type box comes first");
  // The separate searches it replaces are gone.
  for (const old of ["openFile", "refreshFiles", "goToRoute", "goToClass", "goToTemplate", "goToBundle"]) assert.ok(!manifest.contributes.commands.some((c) => c.id === manifest.name + "." + old));
  assert.match(src, /for \(const c of \[openFileCommand, refreshFilesCommand, goToRouteCommand, goToClassCommand, goToTemplateCommand, goToBundleCommand\]\) c\.dispose\(\)/);
  const items = readFileSync(join(repo, "plugin/oro-items.mjs"), "utf8");
  for (const f of ["oro.json", "routes.json", "bundles.json", "templates.json"]) assert.ok(items.includes('name: "' + f + '"'), f);
  assert.match(readFileSync(join(repo, "plugin/symfony.ts"), "utf8"), /^import \{ [^}]*\} from "\.\/main\.ts";$/m);
  // Rebuild Index comes from the Symfony commands, on the three-key chord with the semicolon.
  const rebuild = manifest.name + ".rebuildIndex";
  assert.deepEqual(manifest.contributes.commands.find((c) => c.id === rebuild), { id: rebuild, title: "Rebuild Index", "title:zh-Hans": "重建索引" });
  assert.deepEqual(manifest.contributes.keybindings.filter((k) => k.command === rebuild), [{ key: "ctrl+shift+;", mac: "cmd+shift+;", command: rebuild }]);
  assert.match(src, /"translations\.json", "translations\.items\.json"/);
});
