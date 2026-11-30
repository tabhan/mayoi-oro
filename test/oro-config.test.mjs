// Named Oro config entries: system configuration (sysconfig.js), features (features.js) and
// placeholders, processes, dashboard widgets, ACL categories and search configs (oroconfigs.js).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fixtureRepo, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const cursor = require("../src/server/cursor.js");
const lookup = require("../src/server/lookup.js");
const platform = require("../src/server/platform.js");
const sysconfig = require("../src/server/sysconfig.js");

const B = "src/Acme/ConfigBundle";
const O = B + "/Resources/config/oro/";
const SYS = O + "system_configuration.yml", FEAT = O + "features.yml", PH = O + "placeholders.yml", PROC = O + "processes.yml";
const DASH = O + "dashboards.yml", CAT = O + "acl_categories.yml", ACLS = O + "acls.yml", SEARCH = O + "search.yml", WSEARCH = O + "website_search.yml";
const SERVICES = B + "/Resources/config/services.yml", DI = B + "/DependencyInjection/Configuration.php";
const TWIG = B + "/Resources/views/Config/page.html.twig", PHP = B + "/Provider/ConfigProvider.php";
const LAYOUT = B + "/Resources/views/layouts/default/config.yml", CONTROLLER = B + "/Controller/ConfigController.php";
const ITEM = B + "/Entity/Item.php:5", FILTER = B + "/Placeholder/Filter.php";

let index;

before(async () => {
  index = new Index(fixtureRepo({ name: "oro" }));
  await index.build();
});

// What the server does for a cursor, in this process: the n-th needle of a file plus an offset.
function at(rel, needle, off = 1, n = 0) {
  const file = join(index.root, rel), text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  let seen = 0;
  for (let line = 0; line < lines.length; line++) {
    for (let i = lines[line].indexOf(needle); i !== -1; i = lines[line].indexOf(needle, i + 1)) {
      if (seen++ === n) return { file, text, pos: { line, character: i + off } };
    }
  }
  throw new Error("not found: " + needle);
}
function target(rel, needle, off, n) {
  const { file, text, pos } = at(rel, needle, off, n);
  const mode = /\.twig$/.test(rel) ? "twig" : /\.php$/.test(rel) ? "php" : "yaml";
  const base = cursor[mode + "Target"](text, pos);
  return { t: platform.target(mode, text, pos, file, index, base) || base, file };
}
const def = async (...a) => { const { t, file } = target(...a); return places(index.root, await lookup.definitionsOf(index, t, file)).sort(); };
const refs = async (...a) => places(index.root, await lookup.referencesOf(index, target(...a).t)).sort();
const hover = (...a) => lookup.hover(index, target(...a).t);
const kind = (...a) => { const t = target(...a).t; return t && t.kind; };
const where = (k, name) => index.platformDefs(k, name).map((d) => d.file.replace(index.root + "/", "") + ":" + (d.line + 1)).sort();

// ---- system configuration ----
test("system configuration: fields, groups and the settings of Configuration.php are indexed", () => {
  assert.deepEqual(where("config.field", "acme_config.enabled"), [SYS + ":10"]);
  assert.deepEqual(where("config.group", "acme_other_group"), [SYS + ":6"]);
  assert.deepEqual(where("config.group.ref", "acme_other_group"), [FEAT + ":15", SYS + ":23"]);
  // Root from the TreeBuilder's constant; a constant key resolves; the commented key is no setting.
  assert.deepEqual(where("config.setting", "acme_config.enabled"), [DI + ":23"]);
  assert.deepEqual(where("config.setting", "acme_config.limit"), [DI + ":24"]);
  assert.deepEqual(where("config.setting", "acme_config.hidden_setting"), [DI + ":25"]);
  assert.deepEqual(where("config.setting", "acme_config.commented"), []);
  assert.deepEqual(where("config.setting", "acme_config.value"), []);
  assert.equal(index.platformDefs("config.setting", "acme_config.limit")[0].character, 16);
});

test("system configuration: settings() reads array() syntax and skips what it cannot resolve", () => {
  const php = "<?php\nconst ROOT = \"acme\";\n$b = new TreeBuilder(Configuration::ROOT);\nSettingsBuilder::append($root, array(\n  'a' => array('value' => 1),\n"
    + "  $name => [],\n  \"b\" => ['value' => fn($x) => $x],\n));\nSettingsBuilder::append($root, $settings);\n";
  assert.deepEqual(sysconfig.settings(php).map((s) => [s.name, s.line, s.character, s.length]), [["acme.a", 4, 3, 1], ["acme.b", 6, 3, 1]]);
  assert.deepEqual(sysconfig.settings("<?php\nSettingsBuilder::append($root, ['a' => []]);\n"), []);
});

test("system configuration: a field's name goes to the field, other strings keep their meaning", async () => {
  // Twig oro_config_value(), PHP ->get(), service arguments, expressions and layout YAML.
  assert.deepEqual(await def(TWIG, "acme_config.enabled", 3), [SYS + ":10"]);
  assert.deepEqual(await def(PHP, "acme_config.enabled", 3), [SYS + ":10"]);
  assert.deepEqual(await def(SERVICES, "'acme_config.enabled'", 3), [SYS + ":10"]);
  assert.deepEqual(await def(PH, "isApplicable(acme_config.enabled)", 16), [SYS + ":10"]);
  assert.deepEqual(await def(LAYOUT, "acme_config.limit", 3), [SYS + ":13"]);
  // A setting without a field goes to Configuration.php.
  assert.deepEqual(await def(TWIG, "acme_config.hidden_setting", 3), [DI + ":25"]);
  // system_configuration.yml: tree items and groups, api_tree keys.
  assert.deepEqual(await def(SYS, "- acme_config.limit", 4), [SYS + ":13"]);
  assert.deepEqual(await def(SYS, "acme_other_group:", 3, 1), [SYS + ":6"]);
  assert.deepEqual(await def(SYS, "acme_group:", 3, 1), [SYS + ":3"]);
  assert.deepEqual(await def(SYS, "acme_config.enabled: ~", 3), [SYS + ":10"]);
  // configurator: '@service::method' is the service and its method.
  assert.deepEqual(await def(SYS, "@acme_config.placeholder.filter::buildForm", 3), [SERVICES + ":2"]);
  assert.deepEqual(await def(SYS, "::buildForm", 4), [FILTER + ":12"]);
  // Other meanings keep their strings: a service id in ->get() and in arguments, an unknown key, a tag's name.
  assert.equal(kind(PHP, "acme_config.placeholder.filter", 3), "maybeService");
  assert.equal(kind(PHP, "acme_config.unknown", 3), "maybeService");
  assert.equal(kind(SERVICES, "'acme_config.placeholder.filter'", 3), "maybeService");
  assert.equal(kind(SERVICES, "name: acme_config.limit", 8), "maybeService");
  assert.equal(kind(SERVICES, "acme_config.placeholder.filter:", 3), "serviceClass");
  assert.equal(kind(SYS, "type: Acme", 8), "class");
});

test("system configuration: a field's key and its setting list every use; hover", async () => {
  const want = [SYS + ":10", DI + ":23", SYS + ":25", SYS + ":30", FEAT + ":4", SERVICES + ":5", PH + ":14", TWIG + ":2", PHP + ":15"].sort();
  assert.deepEqual(await def(SYS, "acme_config.enabled:", 3), want);
  assert.deepEqual(await def(DI, "'enabled' =>", 3), want);
  assert.deepEqual(await refs(TWIG, "acme_config.enabled", 3), want);
  // The tag named like the field is no use of it; the layout expression is.
  assert.deepEqual(await def(SYS, "acme_config.limit:", 3), [SYS + ":13", DI + ":24", SYS + ":26", FEAT + ":16", LAYOUT + ":7"].sort());
  assert.deepEqual(await def(DI, "self::LIMIT =>", 7), [SYS + ":13", DI + ":24", SYS + ":26", FEAT + ":16", LAYOUT + ":7"].sort());
  assert.deepEqual(await def(SYS, "acme_other_group:", 3), [SYS + ":6", SYS + ":23", FEAT + ":15"].sort());

  const h = hover(TWIG, "acme_config.enabled", 3);
  assert.match(h, /\*\*system configuration\*\* `acme_config\.enabled`/);
  assert.ok(h.includes("field in `" + SYS + ":10` (boolean)") && h.includes("setting in `" + DI + ":23`"), h);
  assert.ok(h.includes("toggles feature `acme_feature` in `" + FEAT + ":2`"), h);
  assert.match(hover(SYS, "acme_group:", 3, 1), /\*\*system configuration group\*\* `acme_group`/);
});

// ---- features ----
test("features: definitions, and each list item goes to what it names", async () => {
  assert.deepEqual(where("feature", "acme_feature"), [FEAT + ":2"]);
  assert.equal(index.platformDefs("feature", "acme_feature")[0].toggle, "acme_config.enabled");
  assert.deepEqual(await def(FEAT, "toggle: acme_config.enabled", 10), [SYS + ":10"]);
  assert.deepEqual(target(FEAT, "- acme_shop_list", 4).t, { kind: "route", id: "acme_shop_list" });
  assert.deepEqual(target(FEAT, "[acme_shop_clone]", 3).t, { kind: "operation", name: "acme_shop_clone" });
  assert.deepEqual(target(FEAT, "- order_flow", 4).t, { kind: "workflow", name: "order_flow" });
  assert.deepEqual(target(FEAT, "- acme-shop-grid", 4).t, { kind: "datagrid", name: "acme-shop-grid" });
  for (const needle of ["- acme_shop_list", "[acme_shop_clone]", "- order_flow", "- acme-shop-grid"]) {
    assert.ok((await def(FEAT, needle, 4)).length > 0, needle);
  }
  assert.deepEqual(await def(FEAT, "- Acme\\ConfigBundle\\Entity\\Item", 4), [ITEM]);
  assert.deepEqual(await def(FEAT, "- acme_other_group", 4), [SYS + ":6"]);
  assert.deepEqual(await def(FEAT, "- acme_config.limit", 4), [SYS + ":13"]);
  assert.deepEqual(await def(FEAT, "- acme_config_item", 4), [PH + ":9"]);
  assert.deepEqual(await def(FEAT, "- acme_widget", 4), [DASH + ":3"]);
  assert.deepEqual(await def(FEAT, "- acme_process", 4), [PROC + ":3"]);
  assert.deepEqual(await def(FEAT, "- acme_feature", 4), [FEAT + ":2"]);
  // Labels and unknown keys name nothing of ours.
  assert.equal(kind(FEAT, "acme.feature.label", 3), "maybeService");
  // The operation's references include the feature that lists it.
  assert.ok((await refs(FEAT, "[acme_shop_clone]", 3)).includes(FEAT + ":7"));
});

test("features: names in Twig, PHP and YAML; a feature's key lists every use; hover", async () => {
  assert.deepEqual(await def(TWIG, "feature_enabled('acme_feature')", 20), [FEAT + ":2"]);
  assert.deepEqual(await def(PHP, "isFeatureEnabled('acme_feature')", 20), [FEAT + ":2"]);
  assert.deepEqual(await def(SERVICES, "[addFeature, ['acme_feature']]", 18), [FEAT + ":2"]);
  assert.deepEqual(await def(SERVICES, "feature: acme_child_feature", 12), [FEAT + ":23"]);
  assert.deepEqual(await def(LAYOUT, "isFeatureEnabled(\"acme_child_feature\")", 20), [FEAT + ":23"]);
  // The call's name, an unknown feature and the tag's name are not features.
  assert.notEqual(kind(TWIG, "feature_enabled('acme_feature')", 3), "feature");
  assert.notEqual(kind(SERVICES, "oro_featuretogle.feature", 20), "feature");

  assert.deepEqual(await def(FEAT, "acme_feature:", 3), [FEAT + ":2", FEAT + ":26", SERVICES + ":7", TWIG + ":1", PHP + ":9"].sort());
  assert.deepEqual(await refs(PHP, "isFeatureEnabled('acme_feature')", 20), [FEAT + ":2", FEAT + ":26", SERVICES + ":7", TWIG + ":1", PHP + ":9"].sort());
  assert.deepEqual(await def(FEAT, "acme_child_feature:", 3), [FEAT + ":23", SERVICES + ":9", LAYOUT + ":7"].sort());
  const h = hover(TWIG, "feature_enabled('acme_feature')", 20);
  assert.match(h, /\*\*feature\*\* `acme_feature`/);
  assert.ok(h.includes("`" + FEAT + ":2` (toggle `acme_config.enabled`)"), h);
});

// ---- placeholders ----
test("placeholders: Twig names, items, templates, filters and actions", async () => {
  assert.deepEqual(await def(TWIG, "{% placeholder acme_config_buttons", 16), [PH + ":3"]);
  assert.deepEqual(await def(TWIG, "placeholder('acme_config_buttons')", 14), [PH + ":3"]);
  assert.equal(kind(TWIG, "{% placeholder acme_config_buttons", 5), null);
  // An item of a placeholder goes to the item; the keys list the uses.
  assert.deepEqual(await def(PH, "acme_config_item:", 3), [PH + ":9"]);
  assert.deepEqual(await def(PH, "acme_config_item:", 3, 1), [PH + ":5", PH + ":9", FEAT + ":18"].sort());
  assert.deepEqual(await def(PH, "acme_config_buttons:", 3), [PH + ":3", TWIG + ":3", TWIG + ":4"].sort());
  assert.deepEqual(await refs(TWIG, "{% placeholder acme_config_buttons", 16), [PH + ":3", TWIG + ":3", TWIG + ":4"].sort());
  // template: '@@Bundle/…' (the escaped @), applicable: '@service->method()', action: Class::method, acl.
  assert.deepEqual(await def(PH, "@@AcmeConfig/Config/item.html.twig", 5), [B + "/Resources/views/Config/item.html.twig:1"]);
  assert.deepEqual(await def(PH, "@acme_config.placeholder.filter->isApplicable", 3), [SERVICES + ":2"]);
  assert.deepEqual(await def(PH, "->isApplicable($entity$)", 4), [FILTER + ":7"]);
  assert.deepEqual(await def(PH, "ConfigController::editAction", 20), [CONTROLLER + ":10"]);
  assert.deepEqual(await def(PH, "Acme\\ConfigBundle\\Entity\\Item)", 6), [ITEM]);
  assert.deepEqual(await def(PH, "acl: [acme_config_edit]", 8), [CONTROLLER + ":9"]);

  const h = hover(TWIG, "{% placeholder acme_config_buttons", 16);
  assert.match(h, /\*\*placeholder\*\* `acme_config_buttons`/);
  assert.match(h, /Items: `acme_config_item`, `acme_config_other_item`/);
  const hi = hover(PH, "acme_config_item:", 3);
  assert.ok(hi.includes("`" + PH + ":9` (template `@@AcmeConfig/Config/item.html.twig`)"), hi);
  assert.match(hi, /In placeholders: `acme_config_buttons`/);
});

// ---- processes, dashboards, ACL categories ----
test("processes: triggers and exclude_definitions go to the definition, which lists them", async () => {
  assert.deepEqual(await def(PROC, "acme_process:", 3, 1), [PROC + ":3"]);
  assert.deepEqual(await def(PROC, "[acme_other_process]", 3), [PROC + ":7"]);
  assert.deepEqual(await def(PROC, "acme_process:", 3), [PROC + ":3", PROC + ":10", FEAT + ":22"].sort());
  assert.deepEqual(await def(PROC, "acme_other_process:", 3), [PROC + ":6", PROC + ":7"]);
  assert.deepEqual(await def(PROC, "entity: Acme", 10), [ITEM]);
  assert.ok(hover(PROC, "acme_process:", 3, 1).includes("(entity `Acme\\ConfigBundle\\Entity\\Item`)"));
});

test("dashboards: a widget's key lists its uses; route and acl go to their targets", async () => {
  assert.deepEqual(await def(DASH, "acme_widget:", 3), [DASH + ":3", FEAT + ":20"].sort());
  assert.ok(hover(DASH, "acme_widget:", 3).includes("**dashboard widget** `acme_widget`"));
  assert.ok(hover(DASH, "acme_widget:", 3).includes("(route `acme_shop_list`)"));
  assert.equal((await def(DASH, "route: acme_shop_list", 9)).length, 1);
  assert.deepEqual(await def(DASH, "acl: acme_config_edit", 7), [CONTROLLER + ":9"]);
});

test("ACL categories: category values in acls.yml and #[Acl] go to acl_categories.yml", async () => {
  assert.deepEqual(await def(ACLS, "category: \"acme_settings\"", 12), [CAT + ":2"]);
  assert.deepEqual(await def(CONTROLLER, "category: 'acme_settings'", 12), [CAT + ":2"]);
  assert.deepEqual(await def(CAT, "acme_settings:", 3), [CAT + ":2", ACLS + ":5", CONTROLLER + ":9"].sort());
  assert.match(hover(ACLS, "category: \"acme_settings\"", 12), /\*\*ACL category\*\* `acme_settings`/);
  // The ACL id next to it is still the ACL.
  assert.equal(kind(CONTROLLER, "acme_config_edit", 3), "acl");
});

// ---- search and the generic fixes ----
test("search: entity keys go to the class; hover and references list its search configs", async () => {
  assert.deepEqual(await def(SEARCH, "Acme\\ConfigBundle\\Entity\\Item:", 6), [ITEM]);
  // website_search.yml has the classes as top-level keys.
  assert.deepEqual(await def(WSEARCH, "Acme\\ConfigBundle\\Entity\\Item:", 6), [ITEM]);
  for (const f of [SEARCH, WSEARCH]) {
    const h = hover(f, "Acme\\ConfigBundle\\Entity\\Item:", 6);
    assert.match(h, /\*\*class\*\* `Acme\\ConfigBundle\\Entity\\Item` — `src\/Acme\/ConfigBundle\/Entity\/Item\.php`/);
    assert.ok(h.includes("- search alias `acme_item` in `" + SEARCH + ":2`"), h);
    assert.ok(h.includes("- website search alias `acme_item_WEBSITE_ID` in `" + WSEARCH + ":1`"), h);
    assert.deepEqual(await refs(f, "Acme\\ConfigBundle\\Entity\\Item:", 6), [SEARCH + ":2", WSEARCH + ":1"]);
  }
  assert.equal((await def(SEARCH, "name: acme_shop_list", 8)).length, 1);
  // expr: '@Class' of query_designer.yml is the class.
  assert.deepEqual(await def(O + "query_designer.yml", "@Acme\\ConfigBundle\\Entity\\Item", 4), [ITEM]);
});

test("usages: the lazy scan finds fields, features and placeholders", async () => {
  const u = await index.usages();
  // Each place once: a bundle's views are read as a view folder and as part of src/.
  const of = (type) => [...new Set(u.list.filter((x) => x.type === type).map((x) => x.file.replace(index.root + "/", "") + ":" + (x.line + 1) + " " + x.id))].sort();
  // Twig, PHP and layout YAML, and the values of the indexed config files (kept by the scan per file).
  assert.deepEqual(of("config"), [LAYOUT + ":7 acme_config.limit", PHP + ":15 acme_config.enabled", TWIG + ":2 acme_config.enabled",
    TWIG + ":5 acme_config.hidden_setting", FEAT + ":4 acme_config.enabled", FEAT + ":16 acme_config.limit", PH + ":14 acme_config.enabled",
    SERVICES + ":5 acme_config.enabled", SYS + ":10 acme_config.enabled", SYS + ":13 acme_config.limit", SYS + ":25 acme_config.enabled",
    SYS + ":26 acme_config.limit", SYS + ":30 acme_config.enabled"].sort());
  assert.deepEqual(of("feature"), [LAYOUT + ":7 acme_child_feature", PHP + ":9 acme_feature", TWIG + ":1 acme_feature"].sort());
  assert.deepEqual(of("placeholder"), [TWIG + ":3 acme_config_buttons", TWIG + ":4 acme_config_buttons"]);
});

// ---- the real servers ----
test("config entries: yaml and twig servers", async () => {
  const root = index.root;
  const yaml = new Client(runServerResolver("tabhan-oro.yaml", root), root);
  const twig = new Client(runServerResolver("tabhan-oro.twig", root), root);
  try {
    await Promise.all([yaml.initialize(), twig.initialize()]);
    for (const f of [FEAT, SYS, PH, WSEARCH]) yaml.open(f, "yaml");
    twig.open(TWIG, "twig");
    const d = async (c, rel, needle, off, n) => places(root, await c.request("textDocument/definition", c.at(rel, needle, off, n))).sort();
    const h = async (c, rel, needle, off, n) => (await c.request("textDocument/hover", c.at(rel, needle, off, n))).contents.value;

    assert.deepEqual(await d(yaml, FEAT, "toggle: acme_config.enabled", 10), [SYS + ":10"]);
    assert.deepEqual(await d(yaml, FEAT, "- acme_config_item", 4), [PH + ":9"]);
    assert.deepEqual(await d(yaml, SYS, "acme_config.enabled:", 3),
      [SYS + ":10", DI + ":23", SYS + ":25", SYS + ":30", FEAT + ":4", SERVICES + ":5", PH + ":14", TWIG + ":2", PHP + ":15"].sort());
    assert.deepEqual(await d(yaml, WSEARCH, "Acme\\ConfigBundle\\Entity\\Item:", 6), [ITEM]);
    assert.match(await h(yaml, FEAT, "- acme_feature", 4), /\*\*feature\*\* `acme_feature`/);

    assert.deepEqual(await d(twig, TWIG, "oro_config_value('acme_config.enabled')", 20), [SYS + ":10"]);
    assert.deepEqual(await d(twig, TWIG, "feature_enabled('acme_feature')", 20), [FEAT + ":2"]);
    assert.deepEqual(await d(twig, TWIG, "{% placeholder acme_config_buttons", 16), [PH + ":3"]);
    assert.match(await h(twig, TWIG, "placeholder('acme_config_buttons')", 14), /\*\*placeholder\*\* `acme_config_buttons`/);
    const r = places(root, await twig.request("textDocument/references",
      { ...twig.at(TWIG, "feature_enabled('acme_feature')", 20), context: { includeDeclaration: true } })).sort();
    assert.deepEqual(r, [FEAT + ":2", FEAT + ":26", SERVICES + ":7", TWIG + ":1", PHP + ":9"].sort());
  } finally {
    yaml.kill();
    twig.kill();
  }
});
