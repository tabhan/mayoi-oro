// The php server: a proxy in front of Intelephense that adds Symfony lookups.
// Skipped when intelephense is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fixtureRepo, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";

const installed = spawnSync("sh", ["-c", "command -v intelephense"]).status === 0;
let root, c;
const CTRL = "src/Controller/HomeController.php";
const NEWS = "src/Service/Newsletter.php";

before(async () => {
  if (!installed) return;
  root = fixtureRepo({ name: "symfony" });
  const launch = runServerResolver("tabhan-symfony.php", root);
  c = new Client(launch, root);
  await c.initialize();
  await c.waitNote((m) => m.method === "indexingEnded");
  c.open(CTRL, "php");
  c.open(NEWS, "php");
});

after(() => c?.kill());

test("resolver wraps Intelephense, keeping its options and configuration", { skip: !installed }, () => {
  const r = runServerResolver("tabhan-symfony.php", root);
  assert.equal(r.args.at(-2), "php");
  assert.match(JSON.parse(r.env.TABHAN_SYMFONY_UPSTREAM).command, /intelephense$/);
  assert.ok(r.initializationOptions.storagePath.endsWith(".mayoi/tabhan-symfony"));
  assert.ok(r.configuration.intelephense.files.exclude.length > 0);
});

test("resolver without Intelephense hands Mayoi its name for the install hint", () => {
  const r = runServerResolver("tabhan-symfony.php", fixtureRepo({ name: "symfony" }), { path: "no-such-intelephense" });
  assert.equal(r.command, "no-such-intelephense");
});

test("a service id string opens its definition", { skip: !installed }, async () => {
  const r = await c.request("textDocument/definition", c.at(CTRL, "'app.newsletter'", 3));
  assert.deepEqual(places(root, r), ["config/services.yaml:15"]);
});

test("a parameter name string opens its definition", { skip: !installed }, async () => {
  const r = await c.request("textDocument/definition", c.at(CTRL, "'app.sender'", 3));
  assert.deepEqual(places(root, r), ["config/services.yaml:5"]);
});

test("the class declaration opens its service definitions", { skip: !installed }, async () => {
  const r = places(root, await c.request("textDocument/definition", c.at(NEWS, "class Newsletter", 8)));
  assert.deepEqual(r.sort(), ["config/services.yaml:11", "config/services.yaml:15", "config/services.yaml:25", "config/services.yaml:29"].sort());
});

test("other definitions still come from Intelephense", { skip: !installed }, async () => {
  const r = await c.request("textDocument/definition", c.at(NEWS, "new self", 5));
  assert.deepEqual(places(root, r), ["src/Service/Newsletter.php:5"]);
});

test("hover on the class declaration adds its services to Intelephense's", { skip: !installed }, async () => {
  const h = await c.request("textDocument/hover", c.at(NEWS, "class Newsletter", 8));
  assert.match(h.contents.value, /Symfony services/);
  assert.match(h.contents.value, /app\.newsletter/);
});

test("references of the class declaration include config", { skip: !installed }, async () => {
  const r = places(root, await c.request("textDocument/references",
    { ...c.at(NEWS, "class Newsletter", 8), context: { includeDeclaration: true } }));
  assert.ok(r.includes("config/services.yaml:15"), r.join("\n"));
  assert.ok(r.includes("config/services.yaml:21"), "alias using @app.newsletter: " + r.join("\n"));
});

test("route names in PHP open the route", { skip: !installed }, async () => {
  assert.deepEqual(places(root, await c.request("textDocument/definition", c.at(CTRL, "'admin_dashboard_index'", 3))),
    ["src/Controller/Admin/DashboardController.php:10"]);
  assert.deepEqual(places(root, await c.request("textDocument/definition", c.at(CTRL, "'acme_hello'", 3))),
    ["vendor/acme/demo-bundle/src/Resources/config/routing.xml:3"]);
});

test("a controller method declaration lists routes from routing files; hover shows them", { skip: !installed }, async () => {
  c.open("src/Controller/HomeController.php", "php");
  assert.deepEqual(places(root, await c.request("textDocument/definition", c.at(CTRL, "function legacy", 10))), ["config/routes.yaml:13"]);
  const h = await c.request("textDocument/hover", c.at(CTRL, "function index", 10));
  assert.match(h.contents.value, /app_home/);
});

test("#[Template] without a name, and a '@Bundle/Resources/...' string, open their files", { skip: !installed }, async () => {
  const CART = "src/Controller/Shop/CartController.php";
  c.open(CART, "php");
  assert.deepEqual(places(root, await c.request("textDocument/definition", c.at(CART, "#[Template]", 3))), ["templates/shop/cart/show_item.html.twig:1"]);
  assert.deepEqual(places(root, await c.request("textDocument/definition", c.at(CART, "@AcmeDemoBundle/Resources/config", 3))),
    ["vendor/acme/demo-bundle/src/Resources/config/services.xml:1"]);
  const h = await c.request("textDocument/hover", c.at(CART, "#[Template]", 3));
  assert.match(h.contents.value, /\*\*template\*\* `shop\/cart\/show_item\.html\.twig`/);
});
