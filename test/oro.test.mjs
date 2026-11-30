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
