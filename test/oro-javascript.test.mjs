// JavaScript files in an Oro project: module names resolve as Oro's webpack
// config does (aliases of jsmodules.yml, bundle public folders, loader
// prefixes), and routing.generate() names a route.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fixtureRepo, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const platform = require("../src/server/platform.js");

const PUB = "src/Acme/ThemeBundle/Resources/public";
const VIEW = PUB + "/js/app/views/banner-view.js";
const AMD = PUB + "/js/app/modules/legacy-module.js";
const BANNER = PUB + "/js/app/components/banner-component.js:1";
const SLIDER = PUB + "/js/lib/slider.js:1";
const HTML = PUB + "/templates/banner.html:1";

let root, c;

before(async () => {
  root = fixtureRepo({ name: "oro" });
  c = new Client(runServerResolver("tabhan-oro.javascript", root, { javascriptPath: "no-such-typescript-language-server" }), root);
  await c.initialize();
  c.open(VIEW, "javascript");
  c.open(AMD, "javascript");
});

after(() => c?.kill());

const def = async (file, needle, offset = 3) => places(root, await c.request("textDocument/definition", c.at(file, needle, offset)));

test("jsModule: bundle modules, aliases and loader prefixes; relative names are left to Node's rules", async () => {
  const index = new Index(root);
  await index.build();
  const file = (name) => (platform.jsModule(index, name, join(root, VIEW)) || "").replace(root + "/", "") || null;
  assert.equal(file("acmetheme/js/app/components/banner-component") + ":1", BANNER);
  assert.equal(file("acme-slider") + ":1", SLIDER);
  assert.equal(file("acme-lib/slider") + ":1", SLIDER);
  assert.equal(file("acme-banner") + ":1", BANNER);
  assert.equal(file("tpl-loader!acmetheme/templates/banner.html") + ":1", HTML);
  assert.equal(file("text!acmetheme/templates/banner.html") + ":1", HTML);
  assert.equal(file("./banner-helper"), null);
  assert.equal(file("../components/banner-component"), null);
  assert.equal(file("acmetheme/js/missing"), null);
  assert.equal(file("routing"), null);
});

test("ES imports open the Oro module", async () => {
  assert.deepEqual(await def(VIEW, "'acmetheme/js/app/components/banner-component'"), [BANNER]);
  assert.deepEqual(await def(VIEW, "'acme-slider'"), [SLIDER]);
  assert.deepEqual(await def(VIEW, "'tpl-loader!acmetheme/templates/banner.html'"), [HTML]);
  assert.deepEqual(await def(VIEW, "'./banner-helper'"), [PUB + "/js/app/views/banner-helper.js:1"]);
  assert.deepEqual(await def(VIEW, "'routing'"), []);
});

test("AMD dependencies and require() open the Oro module", async () => {
  assert.deepEqual(await def(AMD, "'acme-lib/slider'"), [SLIDER]);
  assert.deepEqual(await def(AMD, "'text!acmetheme/templates/banner.html'"), [HTML]);
  assert.deepEqual(await def(AMD, "'acmetheme/js/missing'"), []);
  assert.deepEqual(await def(AMD, "require('acme-banner')", 10), [BANNER]);
});

test("hover shows the module's file", async () => {
  const h = await c.request("textDocument/hover", c.at(VIEW, "'acme-slider'", 3));
  assert.equal(h.contents.value, "**module** `acme-slider` — `" + SLIDER.slice(0, -2) + "`");
});

test("routing.generate() opens the route; other strings are not guessed", async () => {
  assert.deepEqual(await def(VIEW, "'acme_shop_list'"), ["src/Acme/ShopBundle/Controller/ShopController.php:10"]);
  const h = await c.request("textDocument/hover", c.at(VIEW, "'acme_shop_list'", 3));
  assert.match(h.contents.value, /\*\*route\*\* `acme_shop_list`/);
  assert.deepEqual(await def(VIEW, "'acme-shop-grid'"), []);
  assert.equal(await c.request("textDocument/hover", c.at(VIEW, "'acme-shop-grid'", 3)), null);
});

test("an imported Oro module's name opens its declaration, a member its definition there", async () => {
  const NUM = PUB + "/js/validator/number.js", SETTINGS = PUB + "/js/locale-settings.js";
  c.open(NUM, "javascript");
  assert.deepEqual(await def(NUM, "localeSettings.getNumberFormats", 3), [SETTINGS + ":6"], "const localeSettings = {, behind export default");
  assert.deepEqual(await def(NUM, "getNumberFormats('decimal')", 3), [SETTINGS + ":15"]);
  assert.deepEqual(await def(NUM, "new BannerView", 6), [VIEW + ":10"], "export default {...}");
  const h = await c.request("textDocument/hover", c.at(NUM, "getNumberFormats('decimal')", 3));
  assert.equal(h.contents.value, "**module** `acmetheme/js/locale-settings` · `getNumberFormats` — `" + SETTINGS + ":15`\n```javascript\ngetNumberFormats: function(style) {\n```");
});
