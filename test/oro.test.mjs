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

// ---- ACL resources ----
const A = "src/Acme/AclBundle";
const A_ACLS = A + "/Resources/config/oro/acls.yml";
const A_GRIDS = A + "/Resources/config/oro/datagrids.yml";
const A_OPS = A + "/Resources/config/oro/actions.yml";
const N_USER = U + "/Resources/config/oro/navigation.yml";
const A_NAV = A + "/Resources/config/oro/navigation.yml";
const A_PH = A + "/Resources/config/oro/placeholders.yml";
const A_CTRL = A + "/Controller/AclController.php";
const A_CHECK = A + "/Provider/AclChecker.php";
const A_TWIG = A + "/Resources/views/Acl/block.html.twig";

test("acls: definitions come from acls.yml and #[Acl] attributes, an id may have several", () => {
  assert.deepEqual(where("acl", "acme_acl_view"), [A_ACLS + ":2"]);
  assert.deepEqual(where("acl", "acme_acl_attr"), [A_CTRL + ":14"]);
  // Defined in acls.yml and in an attribute whose arguments span lines.
  assert.deepEqual(where("acl", "acme_acl_both"), [A_ACLS + ":15", A_CTRL + ":21"].sort());
  const attr = index.platformDefs("acl", "acme_acl_attr")[0];
  assert.deepEqual([attr.source, attr.type, attr.permission, attr.cls], ["attribute", "entity", "VIEW", "Oro\\Bundle\\UserBundle\\Entity\\User"]);
  const yml = index.platformDefs("acl", "acme_acl_view")[0];
  assert.deepEqual([yml.source, yml.type, yml.permission, yml.cls], ["yaml", "entity", "VIEW", "Oro\\Bundle\\UserBundle\\Entity\\User"]);
  // Not ACLs: names of routes, the plain string, permissions.
  for (const n of ["acme_acl_view_route", "VIEW", "CREATE", "ALLOWED"]) assert.deepEqual(index.platformDefs("acl", n), []);
});

test("acls: keys that take an ACL id are indexed; permission arrays are not ACLs", () => {
  assert.deepEqual(where("acl.ref", "acme_acl_view"), [A_GRIDS + ":3", A_PH + ":5", W_TRANS + ":8", N_USER + ":7"].sort());
  assert.deepEqual(where("acl.ref", "acme_acl_both"), [A_PH + ":5"]);
  assert.deepEqual(where("acl.ref", "acme_acl_manage"), [A_OPS + ":7", A_PH + ":8"].sort());
  assert.deepEqual(where("acl.ref", "acme_acl_attr"), [A_CTRL + ":30", A_CTRL + ":33", A_NAV + ":6"].sort());
  // [CREATE, 'entity:Class'] and ALLOWED name no ACL.
  for (const n of ["CREATE", "ALLOWED", "entity:Oro\\Bundle\\UserBundle\\Entity\\User", "VIEW"]) assert.deepEqual(index.platformDefs("acl.ref", n), []);
});

test("acls: Twig and PHP uses are found in calls only", async () => {
  const list = (await index.usages()).list.filter((u) => u.type === "acl");
  const at = (f) => [...new Set(list.filter((u) => u.file.endsWith(f)).map((u) => u.id + ":" + (u.line + 1)))].sort();
  assert.deepEqual(at("block.html.twig"), ["acme_acl_attr:1", "acme_acl_view:2"]);
  assert.deepEqual(at("AclChecker.php"), ["acme_acl_manage:9"]);
  // The plain string after the call on the same line is not a use.
  assert.equal(list.filter((u) => u.file.endsWith("AclChecker.php")).length, 1);
});

test("acls: only ids of ACL calls and keys resolve; inside a call the ACL wins over a same-named route", () => {
  const platform = require("../src/server/platform.js");
  const fake = (o = {}) => ({
    _platform: new Map([["acl", new Map()]]),
    platformDefs: (k, n) => (k === "acl" && n === "my_acl" ? [{}] : []),
    service: () => (o.svc ? [{}] : []), param: () => [], route: () => (o.route ? [{}] : []),
  });
  const call = "{% if is_granted('my_acl') %}", plain = "{{ path('my_acl') }}";
  const t = (lang, text, needle, idx, base = null) => platform.target(lang, text, { line: 0, character: text.indexOf(needle) + 2 }, "/p/a." + lang, idx, base);
  assert.deepEqual(t("twig", call, "my_acl", fake()), { kind: "acl", name: "my_acl" });
  assert.equal(t("twig", plain, "my_acl", fake()), null);
  assert.deepEqual(t("twig", call, "my_acl", fake({ route: true })), { kind: "acl", name: "my_acl" });
  const php = "$c->isGranted('my_acl');", base = { kind: "maybeService", id: "my_acl" };
  assert.deepEqual(t("php", php, "my_acl", fake(), base), { kind: "acl", name: "my_acl" });
  assert.equal(t("php", "return ['my_acl'];", "my_acl", fake(), base), null);
  assert.deepEqual(t("php", php, "my_acl", fake({ svc: true }), base), { kind: "acl", name: "my_acl" });
  // An unknown id keeps the default meaning.
  assert.equal(t("twig", "{{ is_granted('other_acl') }}", "other_acl", fake()), null);
  // YAML: the key names the id.
  assert.deepEqual(t("yaml", "acl_resource: my_acl", "my_acl", fake(), { kind: "maybeService", id: "my_acl" }), { kind: "acl", name: "my_acl" });
  assert.equal(t("yaml", "label: my_acl", "my_acl", fake(), { kind: "maybeService", id: "my_acl" }), null);
  assert.equal(t("yaml", "acl_resource: [EDIT, $.data]", "EDIT", fake()), null);
});

test("acls: yaml and twig servers", async () => {
  const root = index.root;
  const yaml = new Client(runServerResolver("tabhan-oro.yaml", root), root);
  const twig = new Client(runServerResolver("tabhan-oro.twig", root), root);
  try {
    await Promise.all([yaml.initialize(), twig.initialize()]);
    for (const f of [A_ACLS, A_GRIDS, A_OPS, A_NAV, A_PH]) yaml.open(f, "yaml");
    twig.open(A_TWIG, "twig");
    const def = async (c, rel, needle, off, n) => places(root, await c.request("textDocument/definition", c.at(rel, needle, off, n))).sort();
    const hover = async (c, rel, needle, off, n) => (await c.request("textDocument/hover", c.at(rel, needle, off, n)))?.contents.value;

    // acl_resource, acl_resource_id and acl (scalar and list) go to the definitions.
    assert.deepEqual(await def(yaml, A_GRIDS, "acl_resource: acme_acl_view", 20), [A_ACLS + ":2"]);
    assert.deepEqual(await def(yaml, A_NAV, "acl_resource_id: acme_acl_attr", 22), [A_CTRL + ":14"]);
    assert.deepEqual(await def(yaml, A_PH, "acl: [acme_acl_view", 10), [A_ACLS + ":2"]);
    assert.deepEqual(await def(yaml, A_PH, "acme_acl_both]", 3), [A_ACLS + ":15", A_CTRL + ":21"].sort());
    assert.deepEqual(await def(yaml, A_PH, "acl: acme_acl_manage", 10), [A_ACLS + ":9"]);
    assert.deepEqual(await def(yaml, A_OPS, "[acme_acl_manage]", 3), [A_ACLS + ":9"]);
    // Permission arrays and plain values are no ACL ids.
    assert.deepEqual(await def(yaml, A_OPS, "[CREATE,", 3), []);
    assert.deepEqual(await def(yaml, A_OPS, "'entity:Oro", 3), []);
    assert.deepEqual(await def(yaml, A_OPS, "ALLOWED", 3), []);
    // Other keys with an ACL-looking value stay as they were.
    assert.deepEqual(await def(yaml, A_OPS, "label: acme.acl.op.plain", 10), []);

    // Hover: the places and what is known.
    let h = await hover(yaml, A_GRIDS, "acl_resource: acme_acl_view", 20);
    assert.match(h, /\*\*ACL\*\* `acme_acl_view`/);
    assert.ok(h.includes(A_ACLS + ":2") && /type entity, permission VIEW, class `Oro\\Bundle\\UserBundle\\Entity\\User`/.test(h), h);
    h = await hover(yaml, A_PH, "acme_acl_both]", 3);
    assert.ok(h.includes(A_ACLS + ":15") && h.includes(A_CTRL + ":21"), h);
    assert.match(h, /\(attribute, type action\)/);
    assert.ok(!await hover(yaml, A_OPS, "[CREATE,", 3));

    // F12 and references on a definition key, from a usage too.
    const view = await def(yaml, A_ACLS, "acme_acl_view:", 3);
    for (const p of [A_ACLS + ":2", A_GRIDS + ":3", A_PH + ":5", A_TWIG + ":2"]) assert.ok(view.includes(p), p + " in " + view.join(" "));
    assert.ok(!view.includes(A_TWIG + ":3"), view.join(" "));
    assert.deepEqual(await refsOf(yaml, A_ACLS, "acme_acl_view:", 3), view);
    assert.deepEqual(await refsOf(yaml, A_GRIDS, "acl_resource: acme_acl_view", 20), view);
    const attrUses = await refsOf(yaml, A_NAV, "acl_resource_id: acme_acl_attr", 22);
    assert.deepEqual(attrUses, [A_CTRL + ":14", A_CTRL + ":30", A_CTRL + ":33", A_NAV + ":6", A_TWIG + ":1"].sort());
    const manage = await refsOf(yaml, A_ACLS, "acme_acl_manage:", 3);
    assert.deepEqual(manage, [A_ACLS + ":9", A_CHECK + ":9", A_OPS + ":7", A_PH + ":8"].sort());

    // bindings: flow map and block item, class and method.
    const inClass = (n) => A_CTRL + ":" + n;
    assert.deepEqual(await def(yaml, A_ACLS, "class: Acme\\AclBundle\\Controller\\AclController, method", 10), [inClass(11)]);
    assert.deepEqual(await def(yaml, A_ACLS, "method: viewAction", 10), [inClass(15)]);
    assert.deepEqual(await def(yaml, A_ACLS, "- class: Acme", 12), [inClass(11)]);
    assert.deepEqual(await def(yaml, A_ACLS, "method: manageAction", 10), [inClass(25)]);
    assert.deepEqual(await def(yaml, A_ACLS, "class: Oro\\Bundle", 10), [USER_CLASS]);

    // Twig: is_granted only.
    assert.deepEqual(await def(twig, A_TWIG, "'acme_acl_attr'", 4, 0), [A_CTRL + ":14"]);
    assert.deepEqual(await def(twig, A_TWIG, "'acme_acl_view'", 4), [A_ACLS + ":2"]);
    assert.deepEqual(await def(twig, A_TWIG, "'acme_acl_attr'", 4, 1), []);
    assert.deepEqual(await def(twig, A_TWIG, "'VIEW'", 3), []);
    assert.match(await hover(twig, A_TWIG, "'acme_acl_view'", 4), /type entity, permission VIEW/);
    assert.deepEqual(await refsOf(twig, A_TWIG, "'acme_acl_view'", 4), view);
  } finally { yaml.kill(); twig.kill(); }
});

test("acls: php attributes and calls (through Intelephense)", { skip: !installed }, async () => {
  const root = index.root;
  const c = new Client(runServerResolver("tabhan-oro.php", root), root);
  try {
    await c.initialize();
    await c.waitNote((m) => m.method === "indexingEnded");
    c.open(A_CTRL, "php");
    const def = async (needle, off, n) => places(root, await c.request("textDocument/definition", c.at(A_CTRL, needle, off, n))).sort();
    // AclAncestor and isGranted go to the definition; the id string of #[Acl] lists the uses.
    assert.deepEqual(await def("AclAncestor('acme_acl_attr", 20), [A_CTRL + ":14"]);
    assert.deepEqual(await def("isGranted('acme_acl_attr", 15), [A_CTRL + ":14"]);
    const uses = await def("id: 'acme_acl_attr'", 8);
    assert.deepEqual(uses, [A_CTRL + ":14", A_CTRL + ":30", A_CTRL + ":33", A_NAV + ":6", A_TWIG + ":1"].sort());
    assert.deepEqual(await def("id: 'acme_acl_both'", 8), [A_ACLS + ":15", A_CTRL + ":21", A_PH + ":5"].sort());
    // A permission and a plain string are not ACLs.
    assert.deepEqual(await def("isGranted('VIEW'", 13), []);
    assert.deepEqual(await def("return 'acme_acl_attr'", 12), []);
    const h = await c.request("textDocument/hover", c.at(A_CTRL, "isGranted('acme_acl_attr", 15));
    assert.match(h.contents.value, /\*\*ACL\*\* `acme_acl_attr`[\s\S]*type entity, permission VIEW/);
  } finally { c.kill(); }
});

// ---- workflows ----
const F = "src/Acme/FlowBundle";
const FC = F + "/Resources/config/oro";
const WF = FC + "/workflows.yml";
const W_ORDER = FC + "/workflows/order_flow.yml";
const W_STEPS = FC + "/workflows/order_flow/steps.yml";
const W_TRANS = FC + "/workflows/order_flow/transitions.yml";
const W_ATTRS = FC + "/workflows/order_flow/attributes.yml";
const W_QUOTE = FC + "/workflows/quote_flow.yml";
const W_SHARED = FC + "/workflows/shared.yml";
const W_EXPRESS = FC + "/workflows/express_flow.yml";
const F_TWIG = F + "/Resources/views/Flow/start.html.twig";
const F_PHP = F + "/Provider/FlowProvider.php";
const wf = (...a) => a.sort();

test("workflows: every part of a workflow is a definition; imports are indexed", () => {
  assert.deepEqual(where("workflow", "order_flow"), wf(W_ORDER + ":2", W_STEPS + ":2", W_TRANS + ":2", W_ATTRS + ":2"));
  // quote_flow: its own part and the as: value of the file import.
  assert.deepEqual(where("workflow", "quote_flow"), wf(W_QUOTE + ":2", W_QUOTE + ":5"));
  assert.deepEqual(where("workflow", "express_flow"), wf(W_EXPRESS + ":2", W_EXPRESS + ":5"));
  assert.deepEqual(where("workflow.ref", "order_flow"), [W_EXPRESS + ":2"]);
  assert.deepEqual(where("workflow.ref", "shared_parts"), [W_QUOTE + ":2"]);
  assert.deepEqual(where("wf.local", "closed"), wf(W_STEPS + ":8", W_QUOTE + ":11"));
  assert.equal(index.platformDefs("wf.local", "closed")[0].section, "steps");
  assert.deepEqual(where("wf.ref", "closed"), wf(W_TRANS + ":5", W_QUOTE + ":14", W_EXPRESS + ":12", W_STEPS + ":0").filter((x) => !x.endsWith(":0")));
});

test("workflows: workflow names in Twig and PHP strings are usages; other strings are not", async () => {
  const list = (await index.usages()).list.filter((u) => u.type === "workflow");
  const at = (f) => [...new Set(list.filter((u) => u.file.endsWith(f)).map((u) => u.id + ":" + (u.line + 1)))].sort();
  assert.deepEqual(at("start.html.twig"), ["order_flow:2"]);
  assert.deepEqual(at("FlowProvider.php"), ["order_flow:9"]);
});

test("workflows: a service, route, parameter or datagrid of the same name keeps the string", () => {
  const platform = require("../src/server/platform.js");
  const fake = (o = {}) => ({
    _platform: new Map(), service: () => (o.svc ? [{}] : []), param: () => [], route: () => [],
    platformDefs: (k, n) => ((k === "workflow" && n === "my_flow") || (k === "datagrid" && n === "my_flow" && o.grid) ? [{}] : []),
  });
  const base = { kind: "maybeService", id: "my_flow" };
  const t = (lang, text, idx, b) => platform.target(lang, text, { line: 0, character: text.indexOf("my_flow") + 2 }, "/p/a." + lang, idx, b);
  assert.deepEqual(t("php", "return 'my_flow';", fake(), base), { kind: "workflow", name: "my_flow" });
  assert.deepEqual(t("twig", "{{ x('my_flow') }}", fake(), null), { kind: "workflow", name: "my_flow" });
  assert.equal(t("php", "return 'my_flow';", fake({ svc: true }), base), null);
  assert.equal(t("php", "return 'my_flow';", fake({ grid: true }), base).kind, "datagrid");
  assert.equal(t("php", "return 'other';", fake(), { kind: "maybeService", id: "other" }), null);
});

test("workflows: yaml and twig servers", async () => {
  const root = index.root;
  const yaml = new Client(runServerResolver("tabhan-oro.yaml", root), root);
  const twig = new Client(runServerResolver("tabhan-oro.twig", root), root);
  try {
    await Promise.all([yaml.initialize(), twig.initialize()]);
    for (const f of [WF, W_ORDER, W_STEPS, W_TRANS, W_ATTRS, W_QUOTE, W_SHARED, W_EXPRESS]) yaml.open(f, "yaml");
    twig.open(F_TWIG, "twig");
    const def = async (c, rel, needle, off, n) => places(root, await c.request("textDocument/definition", c.at(rel, needle, off, n))).sort();
    const hover = async (c, rel, needle, off, n) => (await c.request("textDocument/hover", c.at(rel, needle, off, n))).contents.value;

    // Local names resolve within their own workflow only: both order_flow and quote_flow have open, closed and close.
    assert.deepEqual(await def(yaml, W_STEPS, "- close", 6), [W_TRANS + ":4"]);
    assert.deepEqual(await def(yaml, W_STEPS, "- reopen", 6), [W_TRANS + ":17"]);
    assert.deepEqual(await def(yaml, W_STEPS, "[reopen]", 2), [W_TRANS + ":17"]);
    assert.deepEqual(await def(yaml, W_TRANS, "step_to: closed", 10), [W_STEPS + ":8"]);
    assert.deepEqual(await def(yaml, W_TRANS, "step_to: open", 10), [W_STEPS + ":4"]);
    assert.deepEqual(await def(yaml, W_TRANS, "transition_definition: finish_definition", 25, 0), [W_ORDER + ":7"]);
    assert.deepEqual(await def(yaml, W_ORDER, "start_step: open", 14), [W_STEPS + ":4"]);
    assert.deepEqual(await def(yaml, W_ORDER, "entity_attribute: order", 20), [W_ATTRS + ":4"]);
    assert.deepEqual(await def(yaml, W_QUOTE, "start_step: open", 14), [W_QUOTE + ":9"]);
    assert.deepEqual(await def(yaml, W_QUOTE, "[close, share]", 2), [W_QUOTE + ":13"]);
    assert.deepEqual(await def(yaml, W_QUOTE, "step_to: closed", 10), [W_QUOTE + ":11"]);
    assert.deepEqual(await def(yaml, W_QUOTE, "transition_definition: quote_definition", 25, 0), [W_QUOTE + ":20"]);
    // quote_flow imports the parts of shared_parts from a file: its steps are in scope.
    assert.deepEqual(await def(yaml, W_QUOTE, "step_to: shared_step", 10), [W_SHARED + ":4"]);
    // A name the workflow does not define does not resolve through another workflow.
    assert.deepEqual(await def(yaml, W_ORDER, "start_step: open", 14), [W_STEPS + ":4"]);

    // express_flow imports order_flow (replacing transitions.reopen): both scopes, nothing of quote_flow.
    assert.deepEqual(await def(yaml, W_EXPRESS, "start_step: rush", 14), [W_EXPRESS + ":8"]);
    assert.deepEqual(await def(yaml, W_EXPRESS, "[close, fast]", 2), [W_TRANS + ":4"]);
    assert.deepEqual(await def(yaml, W_EXPRESS, "[close, fast]", 9), [W_EXPRESS + ":11"]);
    assert.deepEqual(await def(yaml, W_EXPRESS, "step_to: closed", 10), [W_STEPS + ":8"]);
    assert.deepEqual(await def(yaml, W_EXPRESS, "transition_definition: finish_definition", 25), [W_ORDER + ":7"]);
    // The imported step open now reaches express_flow's own reopen, not the replaced one.
    assert.deepEqual(await refsOf(yaml, W_EXPRESS, "reopen:", 2), wf(W_EXPRESS + ":14", W_STEPS + ":7", W_STEPS + ":9"));

    // imports: workflow: X goes to X's parts; as: lists the uses of the new name; resource: opens the file.
    assert.deepEqual(await def(yaml, W_EXPRESS, "workflow: order_flow", 14), wf(W_ORDER + ":2", W_STEPS + ":2", W_TRANS + ":2", W_ATTRS + ":2"));
    assert.deepEqual(await def(yaml, W_QUOTE, "workflow: shared_parts", 14), [W_SHARED + ":2"]);
    assert.deepEqual(await def(yaml, W_QUOTE, "resource: 'shared.yml'", 14), [W_SHARED + ":1"]);
    assert.deepEqual(await def(yaml, WF, "workflows/order_flow.yml", 5), [W_ORDER + ":1"]);
    assert.deepEqual(await def(yaml, WF, "@AcmeFlowBundle:workflows/quote_flow.yml", 8), [W_QUOTE + ":1"]);
    assert.deepEqual(await def(yaml, W_EXPRESS, "as: express_flow", 6), wf(W_EXPRESS + ":2", W_EXPRESS + ":5"));

    // F12 on a definition key lists the usages; references are the same.
    const open = await def(yaml, W_STEPS, "open:", 2);
    assert.deepEqual(open, wf(W_STEPS + ":4", W_ORDER + ":5", W_TRANS + ":18"));
    assert.deepEqual(await refsOf(yaml, W_STEPS, "open:", 2), open);
    assert.deepEqual(await refsOf(yaml, W_ORDER, "start_step: open", 14), open);
    assert.deepEqual(await def(yaml, W_QUOTE, "open:", 2), wf(W_QUOTE + ":9", W_QUOTE + ":7"));
    assert.deepEqual(await def(yaml, W_ORDER, "finish_definition: {}", 4), wf(W_ORDER + ":7", W_TRANS + ":6", W_TRANS + ":19"));
    assert.deepEqual(await def(yaml, W_ATTRS, "order:", 2), wf(W_ATTRS + ":4", W_ORDER + ":4"));

    // Workflow names: parts, imports of the name, strings in Twig and PHP.
    const order = await def(yaml, W_ORDER, "order_flow:", 3);
    assert.deepEqual(order, wf(W_ORDER + ":2", W_STEPS + ":2", W_TRANS + ":2", W_ATTRS + ":2", W_EXPRESS + ":2", F_TWIG + ":2", F_PHP + ":9"));
    assert.deepEqual(await refsOf(yaml, W_EXPRESS, "workflow: order_flow", 14), order);
    assert.deepEqual(await def(twig, F_TWIG, "'order_flow'", 5), wf(W_ORDER + ":2", W_STEPS + ":2", W_TRANS + ":2", W_ATTRS + ":2"));
    assert.deepEqual(await refsOf(twig, F_TWIG, "'order_flow'", 5), order);
    // A step name in a Twig string is not a workflow.
    assert.deepEqual(await def(twig, F_TWIG, "'closed'", 5), []);

    // Hover.
    const hw = await hover(twig, F_TWIG, "'order_flow'", 5);
    assert.match(hw, /\*\*workflow\*\* `order_flow`/);
    for (const f of [W_ORDER, W_STEPS, W_TRANS, W_ATTRS]) assert.ok(hw.includes(f + ":2"), hw);
    const hx = await hover(yaml, W_EXPRESS, "as: express_flow", 6);
    assert.match(hx, /\(imports `order_flow`\)/);
    const hs = await hover(yaml, W_TRANS, "step_to: closed", 10);
    assert.match(hs, /\*\*step\*\* `closed` of workflow `order_flow`/);
    assert.ok(hs.includes(W_STEPS + ":8") && !hs.includes(W_QUOTE), hs);
    const ht = await hover(yaml, W_STEPS, "- reopen", 6);
    assert.match(ht, /\*\*transition\*\* `reopen`/);
    assert.ok(ht.includes(W_TRANS + ":17"), ht);

    // Other meanings inside workflow files keep working.
    assert.deepEqual(await def(yaml, W_TRANS, "- acme_shop_list", 4), [S + "/Controller/ShopController.php:10"]);
    assert.deepEqual(await def(yaml, W_TRANS, "- acme-shop-grid", 4), [LAYOUT_GRIDS + ":2", SHOP_GRIDS + ":2"].sort());
    assert.deepEqual(await def(yaml, W_TRANS, "- Oro\\Bundle", 10), [USER_CLASS]);
    assert.deepEqual(await def(yaml, W_ORDER, "entity: Oro", 12), [USER_CLASS]);
    assert.deepEqual(await def(yaml, W_ATTRS, "class: Oro", 12), [USER_CLASS]);
    assert.deepEqual(await def(yaml, W_TRANS, "transition_service: 'acme", 25), [S + "/Resources/config/services.yml:2"]);
    assert.deepEqual(await def(yaml, W_TRANS, "form_type: Acme", 14), [S + "/Provider/GridProvider.php:5"]);
    assert.deepEqual(await def(yaml, W_TRANS, "acl_resource: acme_acl_view", 18), [A_ACLS + ":2"]);
  } finally { yaml.kill(); twig.kill(); }
});

test("workflows: php strings (through Intelephense)", { skip: !installed }, async () => {
  const root = index.root;
  const c = new Client(runServerResolver("tabhan-oro.php", root), root);
  try {
    await c.initialize();
    await c.waitNote((m) => m.method === "indexingEnded");
    c.open(F_PHP, "php");
    const def = async (needle, off) => places(root, await c.request("textDocument/definition", c.at(F_PHP, needle, off))).sort();
    assert.deepEqual(await def("'order_flow'", 5), wf(W_ORDER + ":2", W_STEPS + ":2", W_TRANS + ":2", W_ATTRS + ":2"));
    assert.deepEqual(await def("'closed'", 5), []);
    const refs = await refsOf(c, F_PHP, "'order_flow'", 5);
    for (const p of [F_TWIG + ":2", F_PHP + ":9", W_EXPRESS + ":2", W_ORDER + ":2"]) assert.ok(refs.includes(p), p + " in " + refs.join(" "));
  } finally { c.kill(); }
});

// ---- menus (navigation.yml) ----
const N_SHOP = S + "/Resources/config/oro/navigation.yml";
const N_TWIG = S + "/Resources/views/Shop/menu.html.twig";
const N_ROUTES = U + "/Resources/config/oro/routing.yml";
const nwhere = (kind, name) => index.platformDefs(kind, name).map((d) => d.file.replace(index.root + "/", "") + ":" + (d.line + 1)).sort();

test("menus: items, menu roots and tree placements are indexed", () => {
  assert.deepEqual(nwhere("nav.item", "user_list"), [N_SHOP + ":7", N_USER + ":4"].sort());
  assert.deepEqual(nwhere("nav.place", "user_list"), [N_SHOP + ":24", N_USER + ":15"].sort());
  assert.deepEqual(nwhere("nav.place", "shop_list"), [N_SHOP + ":23", N_SHOP + ":28"].sort());
  assert.deepEqual(nwhere("nav.menu", "application_menu"), [N_SHOP + ":19", N_USER + ":11"].sort());
  assert.deepEqual(nwhere("nav.menu", "shop_menu"), [N_SHOP + ":26"]);
  const d = index.platformDefs("nav.item", "user_list").find((x) => x.file.includes("UserBundle"));
  assert.equal(d.route, "oro_user_index");
  assert.equal(d.label, "acme.user.list");
  const p = index.platformDefs("nav.place", "user_list").find((x) => x.file.includes("UserBundle"));
  assert.deepEqual([p.menu, p.parent], ["application_menu", "system_tab"]);
  // Tree and items keys of one file are not mixed up.
  assert.deepEqual(index.platformDefs("nav.item", "system_tab"), []);
  assert.deepEqual(index.platformDefs("nav.menu", "user_list"), []);
});

test("menus: extras.routes follow Oro's RoutePatternVoter", () => {
  const nav = require("../src/server/navigation.js");
  const names = (p) => nav.matchingRoutes(index, p);
  assert.deepEqual(names("oro_user_*"), ["oro_user_index", "oro_user_profile", "oro_user_view"]);
  assert.deepEqual(names("/^oro_user_(index|view)$/"), ["oro_user_index", "oro_user_view"]);
  assert.deepEqual(names("oro_user_profile"), ["oro_user_profile"]);
  assert.deepEqual(names("oro_nope"), []);
  // "*" is \w+: it needs at least one character, and the pattern is anchored.
  assert.deepEqual(names("oro_user_profil*"), ["oro_user_profile"]);
  assert.deepEqual(names("user_*"), []);
});

test("menus: Twig menu functions are usages; other strings are not", async () => {
  const list = (await index.usages()).list.filter((u) => u.type === "nav.menu");
  assert.deepEqual([...new Set(list.map((u) => u.id + ":" + (u.line + 1)))].sort(), ["application_menu:2", "application_menu:4", "shop_menu:1"]);
});

test("menus: yaml and twig servers", async () => {
  const root = index.root;
  const yaml = new Client(runServerResolver("tabhan-oro.yaml", root), root);
  const twig = new Client(runServerResolver("tabhan-oro.twig", root), root);
  try {
    await Promise.all([yaml.initialize(), twig.initialize()]);
    for (const f of [N_USER, N_SHOP]) yaml.open(f, "yaml");
    twig.open(N_TWIG, "twig");
    const def = async (c, rel, needle, off, n) => places(root, await c.request("textDocument/definition", c.at(rel, needle, off, n))).sort();
    const hover = async (c, rel, needle, off, n) => (await c.request("textDocument/hover", c.at(rel, needle, off, n)))?.contents.value;
    const ROUTE = (n) => N_ROUTES + ":" + n;

    // 1. A tree item key, at any depth, goes to its definitions in every file.
    const items = [N_SHOP + ":7", N_USER + ":4"].sort();
    assert.deepEqual(await def(yaml, N_USER, "user_list: ~", 3), items);
    assert.deepEqual(await def(yaml, N_SHOP, "shop_list: ~", 3, 0), [N_SHOP + ":11"]);
    assert.deepEqual(await def(yaml, N_SHOP, "user_list: ~", 3), items);
    // No item definition: nothing.
    assert.deepEqual(await def(yaml, N_SHOP, "ghost_item: ~", 3), []);
    // A menu name under tree goes to every root of that name.
    assert.deepEqual(await def(yaml, N_USER, "application_menu:", 3), [N_SHOP + ":19", N_USER + ":11"].sort());
    assert.deepEqual(await def(yaml, N_SHOP, "shop_menu:", 3), [N_SHOP + ":26"]);
    // Keys that are no menu or item (children, system_tab) give nothing.
    assert.deepEqual(await def(yaml, N_USER, "system_tab:", 3), []);

    // 2. An item key in items lists its places: tree placements and definitions.
    assert.deepEqual(await def(yaml, N_USER, "            user_list:", 14), [N_SHOP + ":24", N_SHOP + ":7", N_USER + ":15", N_USER + ":4"].sort());
    assert.deepEqual(await def(yaml, N_SHOP, "            shop_list:", 14, 0), [N_SHOP + ":11", N_SHOP + ":23", N_SHOP + ":28"].sort());

    // 3. route: goes to the route; an unknown route gives nothing.
    assert.deepEqual(await def(yaml, N_USER, "route: oro_user_index", 10), [ROUTE(4)]);
    assert.deepEqual(await def(yaml, N_SHOP, "route: acme_shop_list", 10), [S + "/Controller/ShopController.php:10"]);

    // 4. titles: keys are route names.
    assert.deepEqual(await def(yaml, N_USER, "oro_user_profile: '%", 4), [ROUTE(1)]);
    assert.deepEqual(await def(yaml, N_USER, "oro_unknown_route:", 4), []);

    // 5. extras.routes: plain names go to the route; patterns give nothing but hover lists the matches.
    assert.deepEqual(await def(yaml, N_USER, "oro_user_profile]", 4), [ROUTE(1)]);
    assert.deepEqual(await def(yaml, N_SHOP, "- acme_shop_list", 5), [S + "/Controller/ShopController.php:10"]);
    assert.deepEqual(await def(yaml, N_USER, "'oro_user_*'", 4), []);
    assert.deepEqual(await def(yaml, N_SHOP, "'/^oro_user_(index", 4), []);
    let h = await hover(yaml, N_USER, "'oro_user_*'", 4);
    assert.match(h, /3 matching routes/);
    for (const n of ["oro_user_index", "oro_user_profile", "oro_user_view"]) assert.ok(h.includes("`" + n + "`"), h);
    h = await hover(yaml, N_SHOP, "'/^oro_user_(index", 4);
    assert.match(h, /2 matching routes/);
    assert.ok(!h.includes("oro_user_profile"), h);
    h = await hover(yaml, N_SHOP, "- acme_shop_*", 5);
    assert.match(h, /1 matching route\b/);

    // 6. acl_resource_id (acls.js) and 7. template: values keep working.
    assert.deepEqual(await def(yaml, N_USER, "acl_resource_id: acme_acl_view", 22), [A + "/Resources/config/oro/acls.yml:2"]);
    assert.deepEqual(await def(yaml, N_SHOP, "template: '@AcmeShop", 14), [S + "/Resources/views/Shop/list.html.twig:1"]);

    // 8. Twig: the menu name goes to the roots; an unknown menu or another string gives nothing.
    assert.deepEqual(await def(twig, N_TWIG, "'shop_menu'", 4, 0), [N_SHOP + ":26"]);
    assert.deepEqual(await def(twig, N_TWIG, "'application_menu'", 4, 0), [N_SHOP + ":19", N_USER + ":11"].sort());
    assert.deepEqual(await def(twig, N_TWIG, "'application_menu'", 4, 1), [N_SHOP + ":19", N_USER + ":11"].sort());
    assert.deepEqual(await def(twig, N_TWIG, "'missing_menu'", 4), []);
    assert.deepEqual(await def(twig, N_TWIG, "'shop_menu'", 4, 1), []);

    // 9. Hover: definition places; an item also shows its route and label.
    h = await hover(yaml, N_SHOP, "user_list: ~", 3);
    assert.match(h, /\*\*menu item\*\* `user_list`/);
    assert.ok(h.includes(N_USER + ":4") && h.includes(N_SHOP + ":7"), h);
    assert.match(h, /route `oro_user_index`, label `acme.user.list`/);
    assert.ok(h.includes("menu `application_menu` under `system_tab`") && h.includes("under `shop_tab`"), h);
    h = await hover(yaml, N_USER, "application_menu:", 3);
    assert.ok(h.includes("**menu** `application_menu`") && h.includes(N_USER + ":11") && h.includes(N_SHOP + ":19"), h);
    assert.match(await hover(twig, N_TWIG, "'shop_menu'", 4, 0), /\*\*menu\*\* `shop_menu`/);
    assert.ok(!await hover(yaml, N_SHOP, "ghost_item: ~", 3));

    // 10. References: a menu lists Twig calls and roots; an item its placements and definitions.
    const app = [N_SHOP + ":19", N_USER + ":11", N_TWIG + ":2", N_TWIG + ":4"].sort();
    assert.deepEqual(await refsOf(yaml, N_USER, "application_menu:", 3), app);
    assert.deepEqual(await refsOf(twig, N_TWIG, "'application_menu'", 4, 0), app);
    assert.deepEqual(await refsOf(yaml, N_SHOP, "shop_menu:", 3), [N_SHOP + ":26", N_TWIG + ":1"].sort());
    assert.deepEqual(await refsOf(yaml, N_SHOP, "user_list: ~", 3), [N_SHOP + ":24", N_SHOP + ":7", N_USER + ":15", N_USER + ":4"].sort());
  } finally { yaml.kill(); twig.kill(); }
});
