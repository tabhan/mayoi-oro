// Controllers and templates, template overrides, bundle paths in PHP, and the bundle and
// template lists: the index and lookups in-process, and the real twig server.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { fixtureRepo, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";
import { bundleItems, templateItems } from "../plugin/lists.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const lookup = require("../src/server/lookup.js");
const twig = require("../src/server/twig.js");
const platform = require("../src/server/platform.js");
const jsdata = require("../src/server/jsdata.js");
const { phpTarget } = require("../src/server/cursor.js");

const CART = "src/Controller/Shop/CartController.php";
const NOTICE = "vendor/acme/demo-bundle/src/Controller/NoticeController.php";
const OVERRIDE = "templates/bundles/AcmeDemoBundle/mail.html.twig";
const ORIGINAL = "vendor/acme/demo-bundle/src/Resources/views/mail.html.twig";
const STORAGE = ".mayoi/tabhan-oro";

let root, index, tw;
const until = async (fn, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("timed out");
};
const stored = (name) => { try { return JSON.parse(readFileSync(join(root, STORAGE, name), "utf8")); } catch (e) { return null; } };

// The target at needle (+offset) in a PHP file of the fixture, and what it resolves to.
function php(rel, needle, off = 1) {
  const text = readFileSync(join(root, rel), "utf8");
  const lines = text.split("\n");
  const line = lines.findIndex((l) => l.includes(needle));
  return { t: phpTarget(text, { line, character: lines[line].indexOf(needle) + off }), file: join(root, rel) };
}
const defs = async (rel, needle, off) => { const { t, file } = php(rel, needle, off); return places(root, await lookup.definitionsOf(index, t, file)); };
const first = (rel) => ({ textDocument: { uri: pathToFileURL(join(root, rel)).href }, position: { line: 0, character: 0 } });

before(async () => {
  root = fixtureRepo({ name: "symfony" });
  index = new Index(root);
  await index.build();
  tw = new Client(runServerResolver("tabhan-oro.twig", root), root);
  await tw.initialize();
  for (const f of [OVERRIDE, ORIGINAL, "templates/shop/cart/list.html.twig", "templates/shop/layout.html.twig"]) tw.open(f, "twig");
});
after(() => tw?.kill());

test("php: #[Template] and @Template without a name open the template guessed from the action", async () => {
  assert.deepEqual(php(CART, "#[Template]", 3).t, { kind: "templateGuess", cls: "App\\Controller\\Shop\\CartController", method: "showItem" });
  assert.deepEqual(await defs(CART, "#[Template]", 3), ["templates/shop/cart/show_item.html.twig:1"]);
  // A bundle's controller: @<Bundle>/<Controller>/<action>.html.twig, the action without "Action".
  assert.deepEqual(await defs(NOTICE, "@Template()", 2), ["vendor/acme/demo-bundle/src/Resources/views/Notice/list.html.twig:1"]);
  const { t, file } = php(NOTICE, "@Template()", 2);
  assert.match(await lookup.hover(index, t, file), /\*\*template\*\* `@AcmeDemo\/Notice\/list\.html\.twig`/);
  // A named #[Template] keeps its name; other words are not the attribute.
  assert.deepEqual(php(CART, "'shop/cart/list.html.twig'", 3).t, { kind: "template", name: "shop/cart/list.html.twig" });
  assert.equal(php(CART, "#[Template('shop", 3).t, null, "the attribute's name with a template given");
  assert.equal(php(CART, "Attribute\\Template;", 11).t, null, "the use statement");
  const doc = "<?php\nclass A {\n    /**\n     * @param Template $t\n     */\n    public function b() {}\n}";
  assert.equal(phpTarget(doc, { line: 3, character: 16 }), null, "a type in another docblock tag");
});

test("php: '@Bundle/Resources/...' strings open the bundle's file", async () => {
  assert.deepEqual(await defs(CART, "@AcmeDemoBundle/Resources/config", 3), ["vendor/acme/demo-bundle/src/Resources/config/services.xml:1"]);
  assert.deepEqual(await defs(CART, "@AcmeDemoBundle/Resources/views", 3), [ORIGINAL + ":1"]);
  assert.deepEqual(php(CART, "'@AcmeDemo/mail.html.twig'", 3).t, { kind: "template", name: "@AcmeDemo/mail.html.twig" }, "a template name stays one");
});

test("the names Twig loads a template file by", () => {
  const names = (rel) => twig.namesOf(index, join(root, rel));
  assert.deepEqual(names(OVERRIDE), [{ name: "@AcmeDemo/mail.html.twig", override: true }]);
  assert.deepEqual(names(ORIGINAL), [{ name: "@AcmeDemo/mail.html.twig", override: false }]);
  assert.deepEqual(names("templates/shop/cart/list.html.twig"), [{ name: "shop/cart/list.html.twig", override: false }]);
  assert.deepEqual(names("src/Twig/AppExtension.php"), []);
});

test("twig: the first line of an override opens the template it replaces, and back", async () => {
  assert.deepEqual(places(root, await tw.request("textDocument/definition", first(OVERRIDE))), [ORIGINAL + ":1"]);
  assert.deepEqual(places(root, await tw.request("textDocument/definition", first(ORIGINAL))), [OVERRIDE + ":1"]);
  const over = (await tw.request("textDocument/hover", first(OVERRIDE))).contents.value;
  assert.match(over, /\*\*template\*\* `@AcmeDemo\/mail\.html\.twig`\n- overrides `vendor\/acme\/demo-bundle\/src\/Resources\/views\/mail\.html\.twig`/);
  const orig = (await tw.request("textDocument/hover", first(ORIGINAL))).contents.value;
  assert.match(orig, /- overridden by `templates\/bundles\/AcmeDemoBundle\/mail\.html\.twig` \(used\)/);
  assert.match(orig, /Used in 4 places:/);
});

test("twig: Find References on the first line lists the templates and controllers that use the file", async () => {
  const refs = async (rel) => places(root, await tw.request("textDocument/references", { ...first(rel), context: {} })).sort();
  // '@AcmeDemo/mail' loads the override; '@!AcmeDemo/mail' only the bundle's own file.
  assert.deepEqual(await refs(OVERRIDE), [CART + ":23", "templates/home/index.html.twig:4", NOTICE + ":17"].sort());
  assert.deepEqual(await refs(ORIGINAL), [CART + ":23", "templates/home/index.html.twig:4", "templates/home/index.html.twig:5", NOTICE + ":17"].sort());
  // #[Template('name')] and include() of a project template.
  assert.deepEqual(await refs("templates/shop/cart/list.html.twig"), [CART + ":15", "templates/shop/cart/show_item.html.twig:2"]);
});

test("twig: a template with no other file of its name goes to its uses; other lines and names keep their meaning", async () => {
  assert.deepEqual(places(root, await tw.request("textDocument/definition", first("templates/shop/layout.html.twig"))),
    ["templates/shop/cart/show_item.html.twig:1"]);
  tw.open("templates/shop/cart/show_item.html.twig", "twig");
  const SHOW = "templates/shop/cart/show_item.html.twig";
  assert.deepEqual(places(root, await tw.request("textDocument/definition", tw.at(SHOW, "shop/layout", 2))), ["templates/shop/layout.html.twig:1"],
    "a template name on the first line");
  assert.deepEqual(await tw.request("textDocument/definition", tw.at(SHOW, "block cart", 2)), [], "the second line");
});

test("bundles.json and templates.json list the bundles and templates for the pickers", async () => {
  const bundles = bundleItems(await until(() => stored("bundles.json")));
  assert.deepEqual(bundles, [{ label: "AcmeDemoBundle", description: "bundle", detail: "vendor/acme/demo-bundle/src",
    file: "vendor/acme/demo-bundle/src/AcmeDemoBundle.php", line: 0 }]);
  const items = templateItems(await until(() => stored("templates.json")));
  const by = (label) => items.filter((i) => i.label === label).map((i) => i.file);
  assert.deepEqual(by("@AcmeDemo/mail.html.twig"), [OVERRIDE, ORIGINAL], "the override first, as Twig loads it");
  assert.deepEqual(by("shop/cart/list.html.twig"), ["templates/shop/cart/list.html.twig"]);
  assert.deepEqual(by("@AcmeDemo/Notice/list.html.twig"), ["vendor/acme/demo-bundle/src/Resources/views/Notice/list.html.twig"]);
  assert.ok(!items.some((i) => i.label.startsWith("bundles/")), "templates/bundles/ holds overrides, not names");
  assert.equal(new Set(items.map((i) => i.file)).size, items.length, "each file once");
});

test("js.json holds the bundles by their asset short name for JavaScript plugins", async () => {
  const js = await until(() => stored("js.json"));
  assert.deepEqual(js, { v: 1, bundles: { acmedemo: join(root, "vendor/acme/demo-bundle/src") }, publicDir: null, aliases: [], jsDomains: ["jsmessages", "validators"] }); // Oro: the default JavaScript domains
  assert.equal(jsdata.shortName("AcmeFooBundle"), "acmefoo");
  assert.equal(jsdata.shortName("App"), "app");
});

test("js.json names the public folder when there is one, and a platform can add to it", async () => {
  mkdirSync(join(root, "public"));
  const saved = platform.jsData;
  try {
    assert.equal((await jsdata.build(index)).publicDir, join(root, "public"));
    platform.jsData = () => ({ aliases: [{ name: "x" }], jsDomains: ["jsmessages"] });
    const js = await jsdata.build(index);
    assert.deepEqual([js.v, js.aliases, js.jsDomains, Object.keys(js.bundles)], [1, [{ name: "x" }], ["jsmessages"], ["acmedemo"]]); // the stub replaces the platform's
  } finally { platform.jsData = saved; }
});

test("templates.json gains a template saved in the editor", async () => {
  await until(() => stored("templates.json"));
  const rel = "templates/shop/new.html.twig";
  writeFileSync(join(root, rel), "<p></p>\n");
  tw.open(rel, "twig");
  tw.send({ method: "textDocument/didSave", params: { textDocument: { uri: tw.uri(rel) } } });
  await until(() => (stored("templates.json") || []).some((x) => x[0] === "shop/new.html.twig"));
});

test("a platform adds to the hover and references of the default targets", async () => {
  const t = { kind: "class", name: "App\\Service\\Newsletter" };
  const plain = await lookup.hover(index, t);
  const place = { file: join(root, "config/routes.yaml"), line: 2, character: 0, length: 4 };
  const saved = { hoverMore: platform.hoverMore, referencesMore: platform.referencesMore };
  platform.hoverMore = (i, x) => (x.kind === "class" ? "More about `" + x.name + "`" : null);
  platform.referencesMore = (i, x) => (x.kind === "class" ? [place, place] : null);
  try {
    assert.equal(await lookup.hover(index, t), plain + "\n\nMore about `App\\Service\\Newsletter`");
    assert.equal(await lookup.hover(index, { kind: "declaration", name: "Other\\Nothing" }), null);
    assert.deepEqual(places(root, await lookup.referencesOf(index, t)), ["config/routes.yaml:3"], "each place once");
  } finally { Object.assign(platform, saved); }
});
