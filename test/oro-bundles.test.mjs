// Bundle-aware navigation (src/server/bundles.js, entities.js): #[Layout] and layout folders,
// public files in PHP, the places that configure an entity, a bundle's class, widget container
// templates, and the bundle and template types of the search box.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { fixtureRepo, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";
import { ALL, SOURCES, countTypes, definitionItems, sourcesFor, typeChoices } from "../plugin/oro-items.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const cursor = require("../src/server/cursor.js");
const lookup = require("../src/server/lookup.js");
const platform = require("../src/server/platform.js");
const twigJs = require("../src/server/twig.js");

const installed = spawnSync("sh", ["-c", "command -v intelephense"]).status === 0;
const B = "src/Acme/CatalogBundle";
const ORO = B + "/Resources/config/oro";
const BRAND = B + "/Entity/Brand.php";
const CTRL = B + "/Controller/BrandController.php";
const FRONT = B + "/Controller/Frontend/BrandController.php";
const FOLDER = B + "/Resources/views/layouts/default/acme_catalog_frontend_brand_view";
const VIEW = B + "/Resources/views/Brand/view.html.twig";
const DIALOG = B + "/Resources/views/Brand/dialog/view.html.twig";
const OVERRIDE = "templates/bundles/AcmeCatalogBundle/Brand/view.html.twig";
const CLS = "Acme\\CatalogBundle\\Entity\\Brand";

let root, index, yaml, twig, phpc;

before(async () => {
  root = fixtureRepo({ name: "oro" });
  index = new Index(root);
  await index.build();
  yaml = new Client(runServerResolver("tabhan-oro.yaml", root), root);
  twig = new Client(runServerResolver("tabhan-oro.twig", root), root);
  await Promise.all([yaml.initialize(), twig.initialize()]);
  for (const f of ["datagrids.yml", "api.yml", "search.yml", "bundles.yml"]) yaml.open(ORO + "/" + f, "yaml");
  yaml.open(FOLDER + "/layout.yml", "yaml");
  for (const f of [VIEW, DIALOG, OVERRIDE, FOLDER + "/brand.html.twig"]) twig.open(f, "twig");
  if (installed) {
    phpc = new Client(runServerResolver("tabhan-oro.php", root), root);
    await phpc.initialize();
    await phpc.waitNote((m) => m.method === "indexingEnded");
    for (const f of [BRAND, CTRL, FRONT, B + "/AcmeCatalogBundle.php"]) phpc.open(f, "php");
  }
});
after(() => { yaml?.kill(); twig?.kill(); phpc?.kill(); });

// The target under the n-th needle of a file (offset characters in), as the servers find it.
function targetAt(rel, needle, offset = 1, n = 0) {
  const file = join(index.root, rel);
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  let seen = 0;
  for (let line = 0; line < lines.length; line++) {
    let i = -1;
    while ((i = lines[line].indexOf(needle, i + 1)) !== -1) {
      if (seen++ !== n) continue;
      const pos = { line, character: i + offset };
      const lang = rel.endsWith(".twig") ? "twig" : rel.endsWith(".php") ? "php" : "yaml";
      const base = { twig: cursor.twigTarget, php: cursor.phpTarget, yaml: cursor.yamlTarget }[lang](text, pos);
      return { t: platform.target(lang, text, pos, file, index, base) || base || (lang === "twig" ? twigJs.fileTarget(pos, file) : null), file };
    }
  }
  throw new Error("not found: " + needle);
}
const def = async (...a) => { const { t, file } = targetAt(...a); return places(index.root, await lookup.definitionsOf(index, t, file)); };
const refs = async (...a) => places(index.root, await lookup.referencesOf(index, targetAt(...a).t)).sort();
const hover = (...a) => { const { t, file } = targetAt(...a); return lookup.hover(index, t, file); };
const first = (c, rel) => ({ textDocument: { uri: pathToFileURL(join(root, rel)).href }, position: { line: 0, character: 0 } });
const until = async (fn, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("timed out");
};

test("#[Layout]: the layout update folder named after the action's route", async () => {
  assert.deepEqual(targetAt(FRONT, "#[Layout(vars", 3).t, { kind: "layout.route", controller: "Acme\\CatalogBundle\\Controller\\Frontend\\BrandController::viewAction",
    action: null, routes: ["acme_catalog_frontend_brand_view"] });
  assert.deepEqual(await def(FRONT, "#[Layout(vars", 3), [FOLDER + "/layout.yml:1", FOLDER + "/brand.html.twig:1"]);
  assert.equal(await hover(FRONT, "#[Layout(vars", 3), "**layout** of route `acme_catalog_frontend_brand_view`\n- theme `default`: `" + FOLDER + "/` (layout.yml, brand.html.twig)");
  // A route no theme has a folder for.
  assert.deepEqual(await def(FRONT, "#[Layout]", 3), []);
  assert.match(await hover(FRONT, "#[Layout]", 3), /route `acme_catalog_frontend_brand_index`\n\nNo theme has a layout update folder of that name\./);
  // #[Layout(action: 'x')], here over several lines, adds the folders named after the action.
  assert.deepEqual(await def(FRONT, "#[Layout(", 3, 1), [FOLDER + "/layout.yml:1", FOLDER + "/brand.html.twig:1"]);
  assert.match(await hover(FRONT, "#[Layout(", 3, 1), /^\*\*layout\*\* of route `acme_catalog_frontend_brand_preview`, `acme_catalog_frontend_brand_view`\n- theme `default`/);
  // Only the attribute: not the import, not Layout::class.
  assert.equal(targetAt(FRONT, "Attribute\\Layout;", 11).t, null);
  assert.equal(targetAt(FRONT, "Layout::class", 2).t, null);
});

test("#[Layout] through the php server", { skip: !installed }, async () => {
  assert.deepEqual(places(root, await phpc.request("textDocument/definition", phpc.at(FRONT, "#[Layout(vars", 3))),
    [FOLDER + "/layout.yml:1", FOLDER + "/brand.html.twig:1"]);
  const h = await phpc.request("textDocument/hover", phpc.at(FRONT, "#[Layout(vars", 3));
  assert.match(h.contents.value, /\*\*layout\*\* of route `acme_catalog_frontend_brand_view`/);
});

test("a layout update in a route's folder: layout: opens the route, and block themes say whose folder it is", async () => {
  assert.deepEqual(places(root, await yaml.request("textDocument/definition", yaml.at(FOLDER + "/layout.yml", "layout:", 1))), [FRONT + ":10"]);
  const h = await yaml.request("textDocument/hover", yaml.at(FOLDER + "/layout.yml", "layout:", 1));
  assert.match(h.contents.value, /\*\*route\*\* `acme_catalog_frontend_brand_view`[\s\S]*Frontend\\BrandController::viewAction/);
  // Other keys of the file, and layout: of a file that is in no route's folder, are not routes.
  assert.deepEqual(await yaml.request("textDocument/definition", yaml.at(FOLDER + "/layout.yml", "actions:", 1)), []);
  assert.equal(targetAt("src/Acme/ThemeBundle/Resources/views/layouts/base/page/layout.yml", "layout:", 1).t.kind, "routeKey");
  const th = await twig.request("textDocument/hover", first(twig, FOLDER + "/brand.html.twig"));
  assert.match(th.contents.value, /Layout folder of route `acme_catalog_frontend_brand_view` → `Acme\\CatalogBundle\\Controller\\Frontend\\BrandController::viewAction`/);
});

test("php: 'bundles/<name>/...' opens the bundle's public file", async () => {
  assert.deepEqual(await def(CTRL, "bundles/acmecatalog/img/brand.svg", 3), [B + "/Resources/public/img/brand.svg:1"]);
  assert.equal(await hover(CTRL, "bundles/acmecatalog/img/brand.svg", 3), "**file** `bundles/acmecatalog/img/brand.svg`\n- `" + B + "/Resources/public/img/brand.svg`");
  assert.deepEqual(await def(CTRL, "bundles/acmecatalog/img/none.svg", 3), [], "a file that is not there");
  if (installed) {
    assert.deepEqual(places(root, await phpc.request("textDocument/definition", phpc.at(CTRL, "bundles/acmecatalog/img/brand.svg", 3))),
      [B + "/Resources/public/img/brand.svg:1"]);
  }
});

test("entities: the class names of Oro config files are indexed with their entry and role", () => {
  const uses = index.platformDefs("entity.use", CLS).map((d) => [d.what, d.owner, d.role, d.file.slice(root.length + 1) + ":" + (d.line + 1)]);
  assert.deepEqual(uses.sort(), [
    ["datagrid", "acme-catalog-brands-grid", "extended_entity_name", ORO + "/datagrids.yml:3"],
    ["datagrid", "acme-catalog-brands-grid", "from", ORO + "/datagrids.yml:9"],
    ["entity.yml", "entity_aliases", "", ORO + "/entity.yml:3"],
    ["feature", "acme_catalog_brands", "entities", ORO + "/features.yml:5"],
    ["operation", "acme_catalog_brand_archive", "entities", ORO + "/actions.yml:5"],
    ["process", "acme_catalog_brand_sync", "entity", ORO + "/processes.yml:4"],
    ["workflow", "acme_catalog_brand_flow", "entity", ORO + "/workflows.yml:3"],
  ].sort());
  assert.deepEqual(index.platformDefs("entity.use", "Acme\\CatalogBundle\\Entity\\Label").map((d) => [d.what, d.owner, d.role]),
    [["datagrid", "acme-catalog-brands-grid", "join"]]);
  // API, search and ACL files are the other modules': no second entry for them.
  assert.ok(!index.platformDefs("entity.use", CLS).some((d) => /(api|search|acls)\.yml$/.test(d.file)));
});

const PLACES = [ORO + "/entity.yml:3", ORO + "/datagrids.yml:3", ORO + "/datagrids.yml:9", ORO + "/api.yml:3", ORO + "/search.yml:2", CTRL + ":14",
  ORO + "/workflows.yml:3", ORO + "/actions.yml:5", ORO + "/processes.yml:4", ORO + "/features.yml:5"];

test("entities: hover on the class declaration lists where Oro configures it", async () => {
  const h = await hover(BRAND, "class Brand", 8);
  assert.equal(h, [
    "**Oro configuration** of `Brand`",
    "- table `acme_catalog_brand`, repository `BrandRepository` at `" + BRAND + ":10`",
    "- `#[Config]` at `" + BRAND + ":11`, routes `acme_catalog_brand_index`, `acme_catalog_brand_view`, scopes entity, ownership, security",
    "- entity.yml `entity_aliases` in `" + ORO + "/entity.yml:3`",
    "- datagrid `acme-catalog-brands-grid` (extended_entity_name, from) in `" + ORO + "/datagrids.yml:3`",
    "- API `api.yml` (entities) in `" + ORO + "/api.yml:3`",
    "- search (alias acme_catalog_brand) in `" + ORO + "/search.yml:2`",
    "- ACL `acme_catalog_brand_view` (VIEW) in `" + CTRL + ":14`",
    "- workflow `acme_catalog_brand_flow` (entity) in `" + ORO + "/workflows.yml:3`",
    "- operation `acme_catalog_brand_archive` (entities) in `" + ORO + "/actions.yml:5`",
    "- process `acme_catalog_brand_sync` (entity) in `" + ORO + "/processes.yml:4`",
    "- feature `acme_catalog_brands` (entities) in `" + ORO + "/features.yml:5`",
  ].join("\n"));
  assert.deepEqual(await refs(BRAND, "class Brand", 8), PLACES.slice().sort());
  assert.equal(await hover(B + "/Entity/Label.php", "class Label", 8),
    "**Oro configuration** of `Label`\n- datagrid `acme-catalog-brands-grid` (join) in `" + ORO + "/datagrids.yml:12`");
  // A class nothing configures has no hover of ours.
  assert.equal(await hover(B + "/Migrations/Schema/AcmeCatalogBundleInstaller.php", "class AcmeCatalogBundleInstaller", 8), null);
});

test("entities: the php server adds the places to Intelephense's hover and references", { skip: !installed }, async () => {
  const h = await phpc.request("textDocument/hover", phpc.at(BRAND, "class Brand", 8));
  assert.match(h.contents.value, /\*\*Oro configuration\*\* of `Brand`[\s\S]*workflow `acme_catalog_brand_flow` \(entity\)/);
  const r = places(root, await phpc.request("textDocument/references", { ...phpc.at(BRAND, "class Brand", 8), context: { includeDeclaration: true } }));
  for (const p of PLACES) assert.ok(r.includes(p), p + " in " + r.join(" "));
  assert.ok(r.includes(CTRL + ":5"), "Intelephense's own references stay: the use statement");
});

test("entities: a class name in YAML gets the places too; API and search hovers keep theirs first", async () => {
  const GRID = ORO + "/datagrids.yml";
  const h = (await yaml.request("textDocument/hover", yaml.at(GRID, "table: Acme\\CatalogBundle\\Entity\\Brand", 12))).contents.value;
  assert.match(h, /^\*\*class\*\* `Acme\\CatalogBundle\\Entity\\Brand` — `src\/Acme\/CatalogBundle\/Entity\/Brand\.php`\n\n\*\*Oro configuration\*\* of `Brand`\n- table `acme_catalog_brand`/);
  assert.match(h, /- process `acme_catalog_brand_sync` \(entity\)/);
  assert.deepEqual(places(root, await yaml.request("textDocument/definition", yaml.at(GRID, "table: Acme\\CatalogBundle\\Entity\\Brand", 12))), [BRAND + ":20"]);
  const r = places(root, await yaml.request("textDocument/references", { ...yaml.at(GRID, "table: Acme\\CatalogBundle\\Entity\\Brand", 12), context: {} }));
  assert.deepEqual(r.sort(), PLACES.slice().sort());
  const api = (await yaml.request("textDocument/hover", yaml.at(ORO + "/api.yml", "Acme\\CatalogBundle\\Entity\\Brand", 3))).contents.value;
  assert.match(api, /^\*\*API entity\*\*[\s\S]*\*\*Oro configuration\*\* of `Brand`[\s\S]*datagrid `acme-catalog-brands-grid`/);
  assert.ok(!/- API `api\.yml`/.test(api), "the API config is listed once");
  const search = (await yaml.request("textDocument/hover", yaml.at(ORO + "/search.yml", "Acme\\CatalogBundle\\Entity\\Brand", 3))).contents.value;
  assert.match(search, /search alias `acme_catalog_brand`[\s\S]*\*\*Oro configuration\*\*[\s\S]*- API `api\.yml`/);
  assert.ok(!/- search \(alias/.test(search), "the search config is listed once");
});

test("a bundle's class: bundles.yml, config files, migrations and folders", async () => {
  const want = [
    "**Oro configuration** of `AcmeCatalogBundle`",
    "- bundles.yml (priority 40) in `" + ORO + "/bundles.yml:2`",
    "",
    "**Oro bundle** `AcmeCatalogBundle` — `" + B + "/`",
    "- `Resources/config/oro/`: actions, api, bundles, datagrids, entity, features, processes, routing, search, workflows",
    "- migrations: installer `Migrations/Schema/AcmeCatalogBundleInstaller.php`, 3 versions, latest `Migrations/Schema/v1_10/`",
    "- layout themes: `default`",
    "- folders: `Resources/views/`, `Resources/public/`, `Controller/`, `Entity/`",
  ].join("\n");
  assert.equal(await hover(B + "/AcmeCatalogBundle.php", "class AcmeCatalogBundle", 8), want);
  assert.deepEqual(await refs(B + "/AcmeCatalogBundle.php", "class AcmeCatalogBundle", 8), [ORO + "/bundles.yml:2"]);
  // From bundles.yml: the class, with the same overview.
  assert.deepEqual(places(root, await yaml.request("textDocument/definition", yaml.at(ORO + "/bundles.yml", "AcmeCatalogBundle", 3))), [B + "/AcmeCatalogBundle.php:7"]);
  const h = (await yaml.request("textDocument/hover", yaml.at(ORO + "/bundles.yml", "AcmeCatalogBundle", 3))).contents.value;
  assert.match(h, /\*\*Oro bundle\*\* `AcmeCatalogBundle`[\s\S]*latest `Migrations\/Schema\/v1_10\/`/);
});

test("widget containers: the dialog template is used where its base template is rendered", async () => {
  const r = async (rel) => places(root, await twig.request("textDocument/references", { ...first(twig, rel), context: {} })).sort();
  assert.deepEqual(await r(DIALOG), [CTRL + ":13"]);
  assert.deepEqual(places(root, await twig.request("textDocument/definition", first(twig, DIALOG))), [CTRL + ":13"]);
  const h = (await twig.request("textDocument/hover", first(twig, DIALOG))).contents.value;
  assert.match(h, /^\*\*template\*\* `@AcmeCatalog\/Brand\/dialog\/view\.html\.twig`\n\nWidget container `dialog` of `@AcmeCatalog\/Brand\/view\.html\.twig`/);
  // A name with no file of its own, only a container's: the name opens the container's template.
  const UPDATE = B + "/Resources/views/Brand/widget/update.html.twig";
  assert.deepEqual(await def(CTRL, "@AcmeCatalog/Brand/update.html.twig", 3), [UPDATE + ":1"]);
  assert.equal(await hover(CTRL, "@AcmeCatalog/Brand/update.html.twig", 3), "**template** `@AcmeCatalog/Brand/update.html.twig`: no file of that name; "
    + "Oro renders its widget containers\n- `@AcmeCatalog/Brand/widget/update.html.twig` — `" + UPDATE + "`");
  assert.deepEqual(await refs(CTRL, "@AcmeCatalog/Brand/update.html.twig", 3), [CTRL + ":21"]);
  twig.open(UPDATE, "twig");
  assert.deepEqual(await r(UPDATE), [CTRL + ":21"]);
  // The template name in #[Template] names its containers.
  assert.match(await hover(CTRL, "@AcmeCatalog/Brand/view.html.twig", 3),
    /\*\*template\*\* `@AcmeCatalog\/Brand\/view\.html\.twig`[\s\S]*Widget containers[^\n]*`@AcmeCatalog\/Brand\/dialog\/view\.html\.twig`/);
});

test("template overrides and uses work in the Oro twig server", async () => {
  assert.deepEqual(places(root, await twig.request("textDocument/definition", first(twig, OVERRIDE))), [VIEW + ":1"]);
  assert.deepEqual(places(root, await twig.request("textDocument/definition", first(twig, VIEW))), [OVERRIDE + ":1"]);
  const r = places(root, await twig.request("textDocument/references", { ...first(twig, VIEW), context: {} })).sort();
  assert.deepEqual(r, [CTRL + ":13", OVERRIDE + ":1"].sort(), "the vendor-style controller's #[Template] and the override's extends");
  const h = (await twig.request("textDocument/hover", first(twig, VIEW))).contents.value;
  assert.match(h, /- overridden by `templates\/bundles\/AcmeCatalogBundle\/Brand\/view\.html\.twig` \(used\)/);
  // A template name on the first line keeps its meaning.
  assert.deepEqual(places(root, await twig.request("textDocument/definition", twig.at(OVERRIDE, "@!AcmeCatalog", 3))), [VIEW + ":1"]);
});

test("search box: bundles and templates are types of their own, and part of All types", async () => {
  const stored = (name) => { try { return JSON.parse(readFileSync(join(root, ".mayoi/tabhan-oro", name), "utf8")); } catch (e) { return null; } };
  const bundles = await until(() => stored("bundles.json"));
  const templates = await until(() => stored("templates.json"));
  const all = definitionItems([{ type: "datagrid", name: "g", file: "f.yml", line: 1 }], [], bundles, templates);
  const of = (type) => all.filter((i) => i.type === type);
  assert.deepEqual(of("bundle").find((i) => i.label === "AcmeCatalogBundle"),
    { type: "bundle", label: "AcmeCatalogBundle", description: "bundle", detail: B, file: B + "/AcmeCatalogBundle.php", line: 0 });
  assert.equal(of("bundle").length, index.bundles.length);
  assert.deepEqual(of("template").filter((i) => i.label === "@AcmeCatalog/Brand/view.html.twig").map((i) => i.file), [OVERRIDE, VIEW]);
  // Layout block themes have names too: Oro's themes use them.
  assert.ok(of("template").some((i) => i.label === "@AcmeCatalog/layouts/default/acme_catalog_frontend_brand_view/brand.html.twig"));
  const counts = countTypes(all, [].concat(...SOURCES.map((s) => s.types)));
  const choices = Object.fromEntries(typeChoices(counts, null).map((c) => [c.label, c.description]));
  assert.equal(choices["All types"], String(all.length));
  assert.equal(choices.bundle, String(of("bundle").length));
  assert.equal(choices.datagrid, "1");
  assert.equal(choices.template, String(of("template").length));
  assert.equal(choices.route, "0");
  // A type is read from its own index file only.
  assert.deepEqual(sourcesFor("template").map((s) => s.name), ["templates.json"]);
  assert.deepEqual(sourcesFor("bundle").map((s) => s.name), ["bundles.json"]);
  assert.deepEqual(sourcesFor("route").map((s) => s.name), ["routes.json"]);
  assert.deepEqual(sourcesFor("JS module").map((s) => s.name), ["oro.json"]);
  assert.deepEqual(sourcesFor("a type of a newer server").map((s) => s.name), ["oro.json"]);
  assert.deepEqual(sourcesFor(ALL).map((s) => s.name), ["oro.json", "routes.json", "bundles.json", "templates.json"]);
  assert.deepEqual(SOURCES[2].make(bundles), of("bundle"));
});
