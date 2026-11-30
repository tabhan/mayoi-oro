// Oro API config (src/server/api.js): api.yml, api_frontend.yml and the other api_*.yml files.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fixtureRepo, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const cursor = require("../src/server/cursor.js");
const lookup = require("../src/server/lookup.js");
const platform = require("../src/server/platform.js");

const A = "src/Acme/ApiBundle";
const API = A + "/Resources/config/oro/api.yml";
const FRONT = A + "/Resources/config/oro/api_frontend.yml";
const SERVICES = A + "/Resources/config/services.yml";
const ORDER = A + "/Entity/Order.php";
const CUSTOMER = A + "/Entity/Customer.php";
const REGION = A + "/Entity/Region.php";
const ITEM = A + "/Entity/OrderItem.php";
const SUMMARY = A + "/Api/Model/OrderSummary.php";
const USER = "vendor/oro/platform/src/Oro/Bundle/UserBundle/Entity/User.php";

let index;

before(async () => {
  index = new Index(fixtureRepo({ name: "oro" }));
  await index.build();
});

// The target at the n-th occurrence of needle in rel plus offset chars, as main.js finds it.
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
      const base = cursor.yamlTarget(text, pos);
      return { t: platform.target("yaml", text, pos, file, index, base) || base, file };
    }
  }
  throw new Error("not found: " + needle);
}
const def = async (...a) => { const { t, file } = targetAt(...a); return places(index.root, await lookup.definitionsOf(index, t, file)).sort(); };
const refs = async (...a) => places(index.root, await lookup.referencesOf(index, targetAt(...a).t)).sort();
const hover = (...a) => lookup.hover(index, targetAt(...a).t);

test("api: entities, aliases and class options are indexed", () => {
  const where = (kind, name) => index.platformDefs(kind, name).map((d) => d.file.replace(index.root + "/", "") + ":" + (d.line + 1)).sort();
  assert.deepEqual(where("api.entity", "Acme\\ApiBundle\\Entity\\Order"), [API + ":12", FRONT + ":3"]);
  assert.deepEqual(where("api.alias", "Acme\\ApiBundle\\Entity\\Order"), [API + ":3"]);
  assert.deepEqual(where("api.ref", "Acme\\ApiBundle\\Api\\Model\\OrderSummary"), [API + ":46", API + ":80", API + ":85"]);
  assert.deepEqual(where("api.ref", "Acme\\ApiBundle\\Entity\\OrderItem"), [API + ":9"]);
  const a = index.platformDefs("api.alias", "Acme\\ApiBundle\\Entity\\Order")[0];
  assert.deepEqual([a.alias, a.plural], ["acmeorder", "acmeorders"]);
  assert.deepEqual(index.platformDefs("api.entity", "Acme\\ApiBundle\\Entity\\Order").find((d) => d.file.endsWith("api_frontend.yml")).sections,
    ["documentation_resource", "actions", "fields", "subresources"]);
});

test("api: an entity key opens the class and lists the other files that configure it", async () => {
  // Order: the class, its alias entry and api_frontend.yml (not the key itself).
  assert.deepEqual(await def(API, "Entity\\Order:", 3, 1), [API + ":3", FRONT + ":3", ORDER + ":8"].sort());
  assert.deepEqual(await def(API, "Entity\\Order:", 3, 0), [API + ":12", FRONT + ":3", ORDER + ":8"].sort());
  assert.deepEqual(await def(FRONT, "Entity\\Order:", 3), [API + ":12", API + ":3", ORDER + ":8"].sort());
  // Configured once: straight to the class.
  assert.deepEqual(await def(API, "Entity\\Customer:", 3), [CUSTOMER + ":5"]);
  // References: every entry, and the options that name the class.
  assert.deepEqual(await refs(API, "Entity\\Order:", 3, 1), [API + ":12", API + ":3", FRONT + ":3"].sort());
  assert.deepEqual(await refs(API, "Model\\OrderSummary:", 3), [API + ":46", API + ":6", API + ":80", API + ":85"].sort());

  const h = hover(FRONT, "Entity\\Order:", 3);
  assert.match(h, /\*\*API entity\*\* `Acme\\ApiBundle\\Entity\\Order` — `src\/Acme\/ApiBundle\/Entity\/Order\.php`/);
  assert.ok(h.includes("- `" + API + ":3` (entity_aliases: alias `acmeorder`, plural `acmeorders`)"), h);
  assert.ok(h.includes("- `" + API + ":12` (entities: documentation_resource, exclusion_policy,"), h);
  assert.ok(h.includes("- `" + FRONT + ":3` (entities: documentation_resource, actions, fields, subresources) ← here"), h);
});

test("api: field names and property paths open the entity's property", async () => {
  assert.deepEqual(await def(API, "id: ~", 1), [ORDER + ":13"]);
  // A field with a property_path: the key and the value open the mapped property.
  assert.deepEqual(await def(API, "name:", 1), [ORDER + ":16"]);
  assert.deepEqual(await def(API, "property_path: label", 16), [ORDER + ":16"]);
  // Properties of traits and parent classes.
  assert.deepEqual(await def(API, "created:", 1), [A + "/Entity/TimestampTrait.php:7"]);
  assert.deepEqual(await def(API, "owner:", 1), [A + "/Entity/BaseEntity.php:10"]);
  // Each segment of a path: through targetEntity (attribute and annotation), typed and promoted properties.
  assert.deepEqual(await def(API, "property_path: customer.region.code", 16), [ORDER + ":20"]);
  assert.deepEqual(await def(API, "property_path: customer.region.code", 26), [CUSTOMER + ":9"]);
  assert.deepEqual(await def(API, "property_path: customer.region.code", 33), [REGION + ":7"]);
  assert.deepEqual(await def(API, "regionCode:", 1), [REGION + ":7"]);
  assert.deepEqual(await def(API, "depends_on: [ customer.name, label ]", 25), [CUSTOMER + ":7"]);
  assert.deepEqual(await def(API, "depends_on: [ customer.name, label ]", 31), [ORDER + ":16"]);
  assert.deepEqual(await def(API, "short: { property_path: label", 25), [ORDER + ":16"]);
  assert.deepEqual(await def(API, "short: {", 1), [ORDER + ":16"]);
  // No property: the getter. Neither: nothing.
  assert.deepEqual(await def(API, "total:", 1), [ORDER + ":34"]);
  assert.deepEqual(await def(API, "amount:", 1), []);
  assert.deepEqual(await def(FRONT, "missing: ~", 1), []);
  // Nested fields belong to the association's target (or target_class).
  assert.deepEqual(await def(API, "name: ~", 1, 0), [CUSTOMER + ":7"]);
  assert.deepEqual(await def(API, "code: ~", 1), [REGION + ":7"]);
  assert.deepEqual(await def(API, "total: ~", 1, 0), [SUMMARY + ":7"]);
  // Lists of fields and paths, filters, sorters and order_by.
  assert.deepEqual(await def(API, "identifier_field_names: [ id, name ]", 26), [ORDER + ":13"]);
  assert.deepEqual(await def(API, "identifier_field_names: [ id, name ]", 30), [ORDER + ":16"]);
  assert.deepEqual(await def(API, "inner_join_associations: [ customer.region ]", 38), [CUSTOMER + ":9"]);
  assert.deepEqual(await def(API, "region:", 1, 1), [CUSTOMER + ":9"]);
  assert.deepEqual(await def(API, "label: ~", 1), [ORDER + ":16"]);
  assert.deepEqual(await def(API, "createdAt: ~", 1), [A + "/Entity/TimestampTrait.php:7"]);
  assert.deepEqual(await def(API, "customer.name: ASC", 10), [CUSTOMER + ":7"]);
  assert.deepEqual(await def(API, "customer.name: ASC", 2), [ORDER + ":20"]);
  // Fields of an action; fields of a sub-resource's action belong to its target.
  assert.deepEqual(await def(API, "label:", 1, 1), [ORDER + ":16"]);
  assert.deepEqual(await def(API, "sku: ~", 1), [ITEM + ":7"]);
  assert.deepEqual(await def(API, "total: ~", 1, 1), [SUMMARY + ":7"]);
  // A field name used elsewhere takes the property_path the entity's fields give it:
  // in an action, as a sub-resource, and from another file that configures the entity.
  assert.deepEqual(await def(API, "items:", 1, 0), [ORDER + ":27"]);
  assert.deepEqual(await def(API, "items: ~", 1), [ORDER + ":27"]);
  assert.deepEqual(await def(API, "items:", 1, 2), [ORDER + ":27"]);
  assert.deepEqual(await def(API, "sku: ~", 1, 1), [ITEM + ":7"]);
  assert.deepEqual(await def(FRONT, "name:", 1), [ORDER + ":16"]);
  assert.deepEqual(await def(FRONT, "items:", 1), [ORDER + ":27"]);
  assert.match(hover(FRONT, "items:", 1), /Target: `Acme\\ApiBundle\\Entity\\OrderItem`[^]*`\/api\/\{entity\}\/\{id\}\/items`[^]*Association `Acme\\ApiBundle\\Entity\\Order::\$lineItems`/);

  assert.match(hover(API, "name:", 1), /\*\*API field\*\* `name` → `Acme\\ApiBundle\\Entity\\Order::\$label` in `src\/Acme\/ApiBundle\/Entity\/Order\.php:16`/);
  assert.match(hover(API, "property_path: customer.region.code", 16), /`customer` → `Acme\\ApiBundle\\Entity\\Order::\$customer`[^]*Points to `Acme\\ApiBundle\\Entity\\Customer`/);
  assert.match(hover(API, "total:", 1), /Order::getTotal\(\)/);
  assert.match(hover(FRONT, "missing: ~", 1), /no property `missing` found in `Acme\\ApiBundle\\Entity\\Order`/);
  assert.match(hover(API, "property_path: _", 15), /not mapped to a property/);
});

test("api: classes, services and files in options; plain values open nothing", async () => {
  assert.deepEqual(await def(API, "target_class: Acme", 20), [SUMMARY + ":5"]);
  assert.deepEqual(await def(API, "request_target_class: Acme", 30), [SUMMARY + ":5"]);
  assert.deepEqual(await def(API, "override_class: Acme", 20), [ITEM + ":5"]);
  assert.deepEqual(await def(API, "data_type: Acme", 15), [SUMMARY + ":5"]);
  // A class that is an API resource: hover tells where it is configured.
  assert.match(hover(API, "target_class: Acme", 20), /\*\*API entity\*\* `Acme\\ApiBundle\\Api\\Model\\OrderSummary`[^]*api\.yml:6` \(entity_aliases: alias `acmeordersummary`/);
  // Services named all and money exist: the values still open nothing.
  assert.deepEqual(await def(API, "exclusion_policy: all", 19), []);
  assert.deepEqual(await def(API, "data_type: money", 12), []);
  assert.match(hover(API, "exclusion_policy: all", 19), /\*\*exclusion_policy\*\* `all`: only the fields configured here/);
  // form_event_subscriber: one id or a list, with or without @.
  assert.deepEqual(await def(API, "form_event_subscriber: acme_api", 30), [SERVICES + ":2"]);
  assert.deepEqual(await def(API, "- acme_api.form.order_subscriber", 5), [SERVICES + ":2"]);
  assert.deepEqual(await def(API, "- '@acme_api.form.audit_subscriber'", 8), [SERVICES + ":4"]);
  // documentation_resource: the Markdown file, as a value and as a list item.
  const md = A + "/Resources/doc/api/order.md:1";
  assert.deepEqual(await def(API, "documentation_resource: '@Acme", 30), [md]);
  assert.deepEqual(await def(FRONT, "- '@AcmeApiBundle", 10), [md]);
});

test("api: hover explains actions and sub-resources; a sub-resource opens its association", async () => {
  const list = hover(API, "get_list:", 2);
  assert.match(list, /\*\*API action\*\* `get_list`: GET `\/api\/acmeorders`/);
  assert.doesNotMatch(list, /Disabled/);
  const del = hover(API, "delete: false", 2);
  assert.match(del, /DELETE `\/api\/acmeorders\/\{id\}`[^]*Disabled here/);
  assert.match(hover(API, "delete_list:", 2), /Disabled here/);
  // No alias entry for User: a placeholder.
  assert.match(hover(FRONT, "get: false", 1), /GET `\/api\/\{entity\}\/\{id\}`/);
  const rel = hover(API, "update_relationship: false", 3);
  assert.match(rel, /PATCH `\/api\/acmeorders\/\{id\}\/relationships\/lineItems`[^]*sub-resource `lineItems` only[^]*Disabled here/);
  assert.deepEqual(await def(API, "get_list:", 2), []);

  const sub = hover(API, "lineItems:", 2);
  assert.match(sub, /\*\*API sub-resource\*\* `lineItems` of `Acme\\ApiBundle\\Entity\\Order`/);
  assert.match(sub, /Target: `Acme\\ApiBundle\\Entity\\OrderItem`/);
  assert.match(sub, /`\/api\/acmeorders\/\{id\}\/relationships\/lineItems`/);
  assert.match(sub, /Association `Acme\\ApiBundle\\Entity\\Order::\$lineItems`/);
  assert.deepEqual(await def(API, "lineItems:", 2), [ORDER + ":27"]);
  // A custom sub-resource: its target class.
  assert.match(hover(API, "summary:", 2, 1), /Target: `Acme\\ApiBundle\\Api\\Model\\OrderSummary`[^]*a custom sub-resource/);
  assert.deepEqual(await def(API, "summary:", 2, 1), [SUMMARY + ":5"]);
});

test("api: only api*.yml files of Resources/config/oro are read", () => {
  const api = require("../src/server/api.js");
  for (const f of ["api.yml", "api_frontend.yml", "api_plain.yml"]) assert.ok(api.isApiFile("/p/src/A/Resources/config/oro/" + f), f);
  for (const f of ["/p/src/A/Resources/config/oro/apidoc.yml", "/p/src/A/Resources/config/api.yml", "/p/config/api.yml"]) assert.ok(!api.isApiFile(f), f);
  const text = "api:\n    entities:\n        Acme\\ApiBundle\\Entity\\Order:\n            fields:\n                id: ~\n";
  assert.equal(platform.target("yaml", text, { line: 4, character: 17 }, "/p/config/other.yml", index, null), null);
  assert.deepEqual(platform.target("yaml", text, { line: 4, character: 17 }, "/p/src/A/Resources/config/oro/api.yml", index, null),
    { kind: "api.property", cls: "Acme\\ApiBundle\\Entity\\Order", path: ["id"], seg: 0, field: "id" });
});

test("api: yaml server", async () => {
  const root = index.root;
  const c = new Client(runServerResolver("tabhan-oro.yaml", root), root);
  try {
    await c.initialize();
    for (const f of [API, FRONT]) c.open(f, "yaml");
    const d = async (rel, needle, off, n) => places(root, await c.request("textDocument/definition", c.at(rel, needle, off, n))).sort();
    const h = async (rel, needle, off, n) => (await c.request("textDocument/hover", c.at(rel, needle, off, n))).contents.value;
    assert.deepEqual(await d(FRONT, "Entity\\Order:", 3), [API + ":12", API + ":3", ORDER + ":8"].sort());
    assert.deepEqual(await d(API, "property_path: customer.region.code", 26), [CUSTOMER + ":9"]);
    assert.deepEqual(await d(API, "form_event_subscriber: acme_api", 30), [SERVICES + ":2"]);
    assert.deepEqual(await d(API, "exclusion_policy: all", 19), []);
    assert.match(await h(API, "delete: false", 2), /\*\*API action\*\* `delete`/);
    assert.match(await h(FRONT, "Entity\\User:", 3), /\*\*API entity\*\* `Oro\\Bundle\\UserBundle\\Entity\\User`/);
    const r = places(root, await c.request("textDocument/references", { ...c.at(FRONT, "Entity\\Order:", 3), context: { includeDeclaration: true } })).sort();
    assert.deepEqual(r, [API + ":12", API + ":3", FRONT + ":3"].sort());
    assert.deepEqual(await d(FRONT, "Entity\\User:", 3), [USER + ":5"]);
  } finally { c.kill(); }
});
