// OroCommerce / OroPlatform behaviour (src/server/platform.js).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fixtureRepo, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");

let index;

before(async () => {
  index = new Index(fixtureRepo({ name: "oro" }));
  await index.build();
});

test("routes: oro_auto loads every bundle's Resources/config/oro/routing.yml", () => {
  const r = (n) => index.route(n).map((d) => [d.fullPath, d.controller]);
  assert.deepEqual(r("oro_user_profile"), [["/user/profile", "Oro\\Bundle\\UserBundle\\Controller\\UserController::profileAction"]]);
  assert.deepEqual(r("acme_shop_list"), [["/shop/list", "Acme\\ShopBundle\\Controller\\ShopController::listAction"]]);
});

// ---- datagrids ----
const U = "vendor/oro/platform/src/Oro/Bundle/UserBundle";
const S = "src/Acme/ShopBundle";
const VENDOR_GRIDS = U + "/Resources/config/oro/datagrids.yml";
const SHOP_GRIDS = S + "/Resources/config/oro/datagrids.yml";
const LAYOUT_GRIDS = S + "/Resources/views/layouts/default/config/datagrids.yml";
const LAYOUT = S + "/Resources/views/layouts/default/page.yml";
const TWIG = S + "/Resources/views/Shop/list.html.twig";
const PHP = S + "/Provider/GridProvider.php";
const USER_CLASS = U + "/Entity/User.php:5";

const installed = spawnSync("sh", ["-c", "command -v intelephense"]).status === 0;
const refsOf = async (c, rel, needle, off, n) => places(index.root, await c.request("textDocument/references",
  { ...c.at(rel, needle, off, n), context: { includeDeclaration: true } })).sort();

test("datagrids: definitions from bundle and layout theme files are indexed, extends too", () => {
  const where = (kind, name) => index.platformDefs(kind, name).map((d) => d.file.replace(index.root + "/", "") + ":" + (d.line + 1)).sort();
  assert.deepEqual(where("datagrid", "users-grid"), [SHOP_GRIDS + ":5", VENDOR_GRIDS + ":5"].sort());
  assert.deepEqual(where("datagrid", "acme-shop-grid"), [LAYOUT_GRIDS + ":2", SHOP_GRIDS + ":2"].sort());
  assert.deepEqual(where("datagrid.extends", "users-grid"), [SHOP_GRIDS + ":3"]);
  assert.equal(index.platformDefs("datagrid", "base-grid")[0].extends, undefined);
});

test("datagrids: a service, route or parameter of the same name keeps the string", () => {
  const platform = require("../src/server/platform.js");
  const fake = (svc) => ({ platformDefs: () => [{}], service: () => (svc ? [{}] : []), param: () => [], route: () => [] });
  const base = { kind: "maybeService", id: "x-grid" };
  const text = "grid_name: x-grid", pos = { line: 0, character: 12 };
  assert.deepEqual(platform.target("yaml", text, pos, "/p/layout.yml", fake(false), base), { kind: "datagrid", name: "x-grid" });
  assert.equal(platform.target("yaml", text, pos, "/p/layout.yml", fake(true), base), null);
  assert.equal(platform.target("yaml", text, pos, "/p/layout.yml", fake(false), { kind: "class", name: "A\\B" }), null);
});

test("datagrids: yaml and twig servers", async () => {
  const root = index.root;
  const yaml = new Client(runServerResolver("tabhan-oro.yaml", root), root);
  const twig = new Client(runServerResolver("tabhan-oro.twig", root), root);
  try {
    await Promise.all([yaml.initialize(), twig.initialize()]);
    for (const f of [VENDOR_GRIDS, SHOP_GRIDS, LAYOUT]) yaml.open(f, "yaml");
    twig.open(TWIG, "twig");
    const def = async (c, rel, needle, off, n) => places(root, await c.request("textDocument/definition", c.at(rel, needle, off, n))).sort();
    const hover = async (c, rel, needle, off, n) => (await c.request("textDocument/hover", c.at(rel, needle, off, n))).contents.value;

    // Classes in grid definitions.
    assert.deepEqual(await def(yaml, VENDOR_GRIDS, "extended_entity_name: 'Oro", 26), [USER_CLASS]);
    assert.deepEqual(await def(yaml, VENDOR_GRIDS, "table: 'Oro", 12), [USER_CLASS]);
    assert.deepEqual(await def(yaml, VENDOR_GRIDS, "join: Oro", 9), [USER_CLASS]);
    assert.deepEqual(await def(yaml, SHOP_GRIDS, "entity: Oro", 10), [USER_CLASS]);

    // extends goes to every definition of the other grid.
    assert.deepEqual(await def(yaml, SHOP_GRIDS, "extends: users-grid", 14), [SHOP_GRIDS + ":5", VENDOR_GRIDS + ":5"].sort());
    assert.deepEqual(await def(yaml, SHOP_GRIDS, "extends: base-grid", 12), [VENDOR_GRIDS + ":2"]);

    // A grid name in layout YAML; hover lists the definitions and the extends chain.
    const want = [LAYOUT_GRIDS + ":2", SHOP_GRIDS + ":2"].sort();
    assert.deepEqual(await def(yaml, LAYOUT, "grid_name: acme-shop-grid", 14), want);
    const h = await hover(yaml, LAYOUT, "grid_name: acme-shop-grid", 14);
    assert.match(h, /\*\*datagrid\*\* `acme-shop-grid`/);
    assert.ok(h.includes(SHOP_GRIDS + ":2") && h.includes(LAYOUT_GRIDS + ":2"), h);
    assert.match(h, /Extends: `users-grid` → `base-grid`/);

    // F12 on a grid's name key lists where it is used.
    const uses = await def(yaml, SHOP_GRIDS, "acme-shop-grid:", 3);
    for (const p of [TWIG + ":2", PHP + ":9", LAYOUT + ":7", LAYOUT_GRIDS + ":2", SHOP_GRIDS + ":2"]) assert.ok(uses.includes(p), p + " in " + uses.join(" "));
    // References are the same from the key and from any usage.
    assert.deepEqual(await refsOf(yaml, SHOP_GRIDS, "acme-shop-grid:", 3), uses);
    assert.deepEqual(await refsOf(yaml, LAYOUT, "grid_name: acme-shop-grid", 14), uses);
    const users = await refsOf(yaml, VENDOR_GRIDS, "users-grid:", 3);
    assert.deepEqual(users, [LAYOUT + ":8", SHOP_GRIDS + ":3", SHOP_GRIDS + ":5", TWIG + ":3", VENDOR_GRIDS + ":5"].sort());

    // Twig: strings in the template.
    assert.deepEqual(await def(twig, TWIG, "'acme-shop-grid'", 5), want);
    assert.deepEqual(await def(twig, TWIG, "'users-grid'", 5), [SHOP_GRIDS + ":5", VENDOR_GRIDS + ":5"].sort());
    assert.match(await hover(twig, TWIG, "'acme-shop-grid'", 5), /Extends: `users-grid` → `base-grid`/);
    assert.deepEqual(await refsOf(twig, TWIG, "'acme-shop-grid'", 5), uses);
    // Other strings stay unresolved.
    assert.deepEqual(await def(twig, TWIG, "'gridName'", 3), []);
  } finally { yaml.kill(); twig.kill(); }
});

test("datagrids: php strings (through Intelephense)", { skip: !installed }, async () => {
  const root = index.root;
  const c = new Client(runServerResolver("tabhan-oro.php", root), root);
  try {
    await c.initialize();
    await c.waitNote((m) => m.method === "indexingEnded");
    c.open(PHP, "php");
    const r = places(root, await c.request("textDocument/definition", c.at(PHP, "'acme-shop-grid'", 5))).sort();
    assert.deepEqual(r, [LAYOUT_GRIDS + ":2", SHOP_GRIDS + ":2"].sort());
    const h = await c.request("textDocument/hover", c.at(PHP, "'acme-shop-grid'", 5));
    assert.match(h.contents.value, /Extends: `users-grid` → `base-grid`/);
    const refs = await refsOf(c, PHP, "'acme-shop-grid'", 5);
    for (const p of [TWIG + ":2", PHP + ":9", LAYOUT + ":7", SHOP_GRIDS + ":2"]) assert.ok(refs.includes(p), p + " in " + refs.join(" "));
  } finally { c.kill(); }
});

// ---- operations and action groups ----
const U_ACTIONS = U + "/Resources/config/oro/actions.yml";
const S_ACTIONS = S + "/Resources/config/oro/actions.yml";
const OPS_TWIG = S + "/Resources/views/Shop/ops.html.twig";
const OPS_PHP = S + "/Provider/OperationProvider.php";
const where = (kind, name) => index.platformDefs(kind, name).map((d) => d.file.replace(index.root + "/", "") + ":" + (d.line + 1)).sort();

test("operations: definitions, extends and action group references are indexed", () => {
  assert.deepEqual(where("operation", "acme_shop_clone"), [S_ACTIONS + ":2", U_ACTIONS + ":5"].sort());
  assert.deepEqual(where("operation", "CLONE"), [U_ACTIONS + ":9"]);
  assert.deepEqual(where("action_group", "acme_shop_group"), [S_ACTIONS + ":41", U_ACTIONS + ":13"].sort());
  assert.equal(index.platformDefs("operation", "acme_shop_clone")[0].extends || index.platformDefs("operation", "acme_shop_clone")[1].extends, "acme_base_op");
  assert.deepEqual(where("operation.ref", "acme_base_op"), [S_ACTIONS + ":3", S_ACTIONS + ":29"].sort());
  assert.deepEqual(where("action_group.ref", "acme_user_group"), [S_ACTIONS + ":24", S_ACTIONS + ":43"]);
  assert.deepEqual(where("action_group.ref", "acme_shop_group"), [S_ACTIONS + ":27"]);
  // replace lists option names, not operations.
  assert.deepEqual(index.platformDefs("operation.ref", "replace"), []);
});

test("operations: Twig and PHP string usages skip all-caps names and unknown strings", async () => {
  const list = (await index.usages()).list.filter((u) => u.type === "operation" || u.type === "action_group");
  const at = (f) => [...new Set(list.filter((u) => u.file.endsWith(f)).map((u) => u.type + ":" + u.id + ":" + (u.line + 1)))].sort();
  assert.deepEqual(at("ops.html.twig"), ["action_group:acme_user_group:2", "operation:acme_shop_clone:1"]);
  assert.deepEqual(at("OperationProvider.php"), ["action_group:acme_shop_group:9", "operation:acme_shop_clone:9"]);
});

test("operations: strings keep their other meanings; all-caps names do not resolve in PHP and Twig", () => {
  const platform = require("../src/server/platform.js");
  const fake = (svc) => ({
    platformDefs: (k, n) => (k === "operation" && /^(DELETE|op_x)$/.test(n) ? [{}] : []),
    service: () => (svc ? [{}] : []), param: () => [], route: () => [],
  });
  const pos = { line: 0, character: 4 };
  const t = (lang, name, idx, base = { kind: "maybeService", id: name }) => platform.target(lang, "x('" + name + "')", pos, "/p/A.php", idx, base);
  assert.deepEqual(t("php", "op_x", fake(false)), { kind: "operation", name: "op_x" });
  assert.equal(t("php", "op_x", fake(true)), null);
  assert.equal(t("php", "DELETE", fake(false)), null);
  assert.equal(t("twig", "DELETE", fake(false), null), null);
  assert.deepEqual(t("twig", "op_x", fake(false), null), { kind: "operation", name: "op_x" });
  assert.equal(t("php", "op_x", fake(false), { kind: "class", name: "A\\B" }), null);
});

test("operations: actions.yml in the yaml server", async () => {
  const root = index.root;
  const yaml = new Client(runServerResolver("tabhan-oro.yaml", root), root);
  const twig = new Client(runServerResolver("tabhan-oro.twig", root), root);
  try {
    await Promise.all([yaml.initialize(), twig.initialize()]);
    for (const f of [S_ACTIONS, U_ACTIONS]) yaml.open(f, "yaml");
    twig.open(OPS_TWIG, "twig");
    const def = async (c, rel, needle, off, n) => places(root, await c.request("textDocument/definition", c.at(rel, needle, off, n))).sort();
    const hover = async (c, rel, needle, off, n) => (await c.request("textDocument/hover", c.at(rel, needle, off, n))).contents.value;

    // extends and substitute_operation: every definition of the operation.
    assert.deepEqual(await def(yaml, S_ACTIONS, "extends: acme_base_op", 14), [U_ACTIONS + ":2"]);
    assert.deepEqual(await def(yaml, S_ACTIONS, "substitute_operation: acme_base_op", 28), [U_ACTIONS + ":2"]);
    assert.deepEqual(await def(yaml, S_ACTIONS, "extends: acme_shop_clone", 14), [S_ACTIONS + ":2", U_ACTIONS + ":5"].sort());
    assert.deepEqual(await def(yaml, U_ACTIONS, "extends: CLONE", 12), [U_ACTIONS + ":9"]);
    // replace lists option names: no navigation.
    assert.deepEqual(await def(yaml, S_ACTIONS, "replace: [acme_base_op]", 14), []);

    // datagrids and routes lists.
    assert.deepEqual(await def(yaml, S_ACTIONS, "- users-grid", 4), [SHOP_GRIDS + ":5", VENDOR_GRIDS + ":5"].sort());
    assert.deepEqual(await def(yaml, S_ACTIONS, "- acme-shop-grid", 4), [LAYOUT_GRIDS + ":2", SHOP_GRIDS + ":2"].sort());
    assert.deepEqual(await def(yaml, S_ACTIONS, "exclude_datagrids: [base-grid]", 22), [VENDOR_GRIDS + ":2"]);
    const route = await def(yaml, S_ACTIONS, "- oro_user_profile", 4);
    assert.equal(route.length, 1);
    assert.ok(route[0].startsWith(U + "/Resources/config/oro/routing.yml:"), route[0]);
    // acme_shop_list is an attribute route: in routes and in exclude_routes.
    const shop = await def(yaml, S_ACTIONS, "- acme_shop_list", 4, 0);
    assert.equal(shop.length, 1, "acme_shop_list: " + shop.join(" "));
    assert.deepEqual(await def(yaml, S_ACTIONS, "- acme_shop_list", 4, 1), shop);

    // classes, template and service keep working.
    assert.deepEqual(await def(yaml, S_ACTIONS, "- Oro\\Bundle", 10), [USER_CLASS]);
    assert.deepEqual(await def(yaml, S_ACTIONS, "form_type: Acme", 14), [S + "/Provider/GridProvider.php:5"]);
    assert.deepEqual(await def(yaml, S_ACTIONS, "service: acme.shop.operation", 12), [S + "/Resources/config/services.yml:2"]);
    assert.deepEqual(await def(yaml, S_ACTIONS, "template: '@AcmeShop", 16), [TWIG + ":1"]);

    // action groups: the call, the list, and an inline map.
    const group = [S_ACTIONS + ":41", U_ACTIONS + ":13"].sort();
    assert.deepEqual(await def(yaml, S_ACTIONS, "action_group: acme_shop_group", 18), group);
    assert.deepEqual(await def(yaml, S_ACTIONS, "- acme_user_group", 4), [U_ACTIONS + ":15"]);
    assert.deepEqual(await def(yaml, S_ACTIONS, "{action_group: acme_user_group}", 20), [U_ACTIONS + ":15"]);

    // Hover: definition files and the extends chain; cycles end.
    let h = await hover(yaml, S_ACTIONS, "extends: acme_base_op", 14);
    assert.match(h, /\*\*operation\*\* `acme_base_op`/);
    assert.ok(h.includes(U_ACTIONS + ":2"), h);
    assert.match(h, /Extends: `CLONE`/);
    h = await hover(yaml, S_ACTIONS, "extends: acme_shop_clone", 14);
    assert.ok(h.includes(S_ACTIONS + ":2") && h.includes(U_ACTIONS + ":5"), h);
    assert.match(h, /Extends: `acme_base_op` → `CLONE`/);
    h = await hover(yaml, S_ACTIONS, "extends: acme_cycle_b", 14);
    assert.match(h, /Extends: `acme_cycle_a`$/);
    h = await hover(yaml, S_ACTIONS, "action_group: acme_shop_group", 18);
    assert.match(h, /\*\*action group\*\* `acme_shop_group`/);
    assert.ok(h.includes(S_ACTIONS + ":41") && h.includes(U_ACTIONS + ":13"), h);

    // F12 and references on a definition key list the uses.
    const opUses = await def(yaml, U_ACTIONS, "acme_base_op:", 3);
    assert.deepEqual(opUses, [S_ACTIONS + ":3", S_ACTIONS + ":29", U_ACTIONS + ":2"].sort());
    assert.deepEqual(await refsOf(yaml, S_ACTIONS, "extends: acme_base_op", 14), opUses);
    const cloneUses = await def(yaml, S_ACTIONS, "acme_shop_clone:", 3);
    for (const p of [OPS_TWIG + ":1", OPS_PHP + ":9", S_ACTIONS + ":2", S_ACTIONS + ":30", U_ACTIONS + ":5"]) assert.ok(cloneUses.includes(p), p + " in " + cloneUses.join(" "));
    const groupUses = await def(yaml, U_ACTIONS, "acme_user_group:", 3);
    for (const p of [OPS_TWIG + ":2", S_ACTIONS + ":24", S_ACTIONS + ":43", U_ACTIONS + ":15"]) assert.ok(groupUses.includes(p), p + " in " + groupUses.join(" "));
    // CLONE and DELETE: the yaml uses only, nothing from Twig or PHP.
    const del = await def(yaml, U_ACTIONS, "DELETE:", 3);
    assert.deepEqual(del, [S_ACTIONS + ":36", U_ACTIONS + ":7"].sort());
    assert.deepEqual(await def(yaml, U_ACTIONS, "CLONE:", 3).then((r) => r.filter((p) => /twig|php/.test(p))), []);

    // Twig strings.
    assert.deepEqual(await def(twig, OPS_TWIG, "'acme_shop_clone'", 5), [S_ACTIONS + ":2", U_ACTIONS + ":5"].sort());
    assert.deepEqual(await def(twig, OPS_TWIG, "'acme_user_group'", 5), [U_ACTIONS + ":15"]);
    assert.deepEqual(await def(twig, OPS_TWIG, "'DELETE'", 3), []);
    assert.match(await hover(twig, OPS_TWIG, "'acme_shop_clone'", 5), /Extends: `acme_base_op` → `CLONE`/);
    assert.deepEqual(await refsOf(twig, OPS_TWIG, "'acme_shop_clone'", 5), cloneUses);
  } finally { yaml.kill(); twig.kill(); }
});

test("operations: php strings (through Intelephense)", { skip: !installed }, async () => {
  const root = index.root;
  const c = new Client(runServerResolver("tabhan-oro.php", root), root);
  try {
    await c.initialize();
    await c.waitNote((m) => m.method === "indexingEnded");
    c.open(OPS_PHP, "php");
    const def = async (needle, off) => places(root, await c.request("textDocument/definition", c.at(OPS_PHP, needle, off))).sort();
    assert.deepEqual(await def("'acme_shop_clone'", 5), [S_ACTIONS + ":2", U_ACTIONS + ":5"].sort());
    assert.deepEqual(await def("'acme_shop_group'", 5), [S_ACTIONS + ":41", U_ACTIONS + ":13"].sort());
    assert.deepEqual(await def("'DELETE'", 3), []);
    assert.deepEqual(await def("'unknown_op'", 3), []);
  } finally { c.kill(); }
});
