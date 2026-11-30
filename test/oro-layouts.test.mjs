// Oro storefront layouts and frontend assets (src/server/layouts.js, assets.js).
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

const T = "src/Acme/ThemeBundle";
const L = T + "/Resources/views/layouts";
const PAGE = L + "/base/page/layout.yml";
const PAGE_TWIG = L + "/base/page/layout.html.twig";
const TEASER = L + "/base/imports/acme_teaser/teaser.yml";
const TEASER_TWIG = L + "/base/imports/acme_teaser/teaser.html.twig";
const SHOP_TEASER = L + "/shop/imports/acme_teaser/extra.yml";
const SHOP = L + "/shop/page/extra.yml";
const SERVICES = T + "/Resources/config/services.yml";
const JSMODULES = T + "/Resources/config/oro/jsmodules.yml";
const THEME_JSMODULES = L + "/base/config/jsmodules.yml";
const BANNER_JS = T + "/Resources/public/js/app/components/banner-component.js:1";
const SLIDER_JS = T + "/Resources/public/js/lib/slider.js:1";
const LOGO = T + "/Resources/public/img/logo.svg:1";
const MAIN_SCSS = T + "/Resources/public/base/scss/main.scss:1";
const BANNER_TYPE = T + "/Layout/BannerType.php:5";

let index;

before(async () => {
  index = new Index(fixtureRepo({ name: "oro" }));
  await index.build();
});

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
      const lang = rel.endsWith(".twig") ? "twig" : "yaml";
      const base = (lang === "twig" ? cursor.twigTarget : cursor.yamlTarget)(text, pos);
      return { t: platform.target(lang, text, pos, file, index, base) || base, file };
    }
  }
  throw new Error("not found: " + needle);
}
const def = async (...a) => { const { t, file } = targetAt(...a); return places(index.root, await lookup.definitionsOf(index, t, file)).sort(); };
const refs = async (...a) => places(index.root, await lookup.referencesOf(index, targetAt(...a).t)).sort();
const hover = (...a) => lookup.hover(index, targetAt(...a).t);

test("layouts: layout update files are read on first use, not indexed", async () => {
  assert.equal([...index.files.keys()].filter((f) => /\/layouts\/[^/]+\/(page|imports)\//.test(f)).length, 0);
  assert.deepEqual(await def(PAGE, "siblingId: banner_text", 12), [PAGE + ":25"]);
});

test("layouts: an import goes to the import folders of the theme and its parents", async () => {
  assert.deepEqual(await def(PAGE, "id: acme_teaser", 5), [TEASER + ":1"]);
  // "- X", from a child theme: its own folder and the parent theme's.
  assert.deepEqual(await def(SHOP, "- acme_teaser", 3), [TEASER + ":1", SHOP_TEASER + ":1"]);
  assert.deepEqual(await def(SHOP, "id: acme_missing", 5), []);
  const h = hover(SHOP, "- acme_teaser", 3);
  assert.match(h, /\*\*layout import\*\* `acme_teaser`/);
  assert.ok(h.includes(L + "/shop/imports/acme_teaser/` (extra.yml)") && h.includes(L + "/base/imports/acme_teaser/` (teaser.yml)"), h);
  assert.match(hover(SHOP, "id: acme_missing", 5), /not found/);
  assert.deepEqual(await refs(PAGE, "id: acme_teaser", 5), [PAGE + ":4", SHOP + ":3", TEASER + ":1"].sort());
});

test("layouts: blockType goes to the tagged block type's class or service", async () => {
  assert.deepEqual(index.platformDefs("layout.block_type", "acme_other"), []);
  assert.deepEqual(await def(PAGE, "blockType: acme_banner", 12), [BANNER_TYPE]);
  // No class of its own (a configurable type): the service definition.
  assert.deepEqual(await def(PAGE, "blockType: acme_teaser", 12), [SERVICES + ":7"]);
  assert.deepEqual(await def(SHOP, "blockType: unknown_type", 12), []);
  const h = hover(PAGE, "blockType: acme_banner", 12);
  assert.match(h, /\*\*layout block type\*\* `acme_banner`/);
  assert.ok(h.includes("service `acme_theme.block_type.banner` → `Acme\\ThemeBundle\\Layout\\BannerType` in `" + SERVICES + ":2`"), h);
  assert.deepEqual(await refs(PAGE, "blockType: acme_teaser", 12), [PAGE + ":26", SERVICES + ":7", SHOP_TEASER + ":7", TEASER + ":8"].sort());
});

test("layouts: block themes open the template, relative to the layout file", async () => {
  assert.deepEqual(await def(PAGE, "themes: 'layout.html.twig'", 10), [PAGE_TWIG + ":1"]);
  assert.deepEqual(await def(PAGE, "- '../form.html.twig'", 5), [L + "/base/form.html.twig:1"]);
  assert.deepEqual(await def(PAGE, "- '@AcmeTheme/layouts", 5), [PAGE_TWIG + ":1"]);
  assert.deepEqual(await def(TEASER, "themes: 'teaser.html.twig'", 10), [TEASER_TWIG + ":1"]);
});

test("layouts: block ids go to where the block is added", async () => {
  // @add, the items of @addTree, its tree, an import's root and inline actions.
  assert.deepEqual(await def(PAGE, "root: page_box", 8), [PAGE + ":15"]);
  assert.deepEqual(await def(PAGE, "page_box:", 2), [PAGE + ":15"]);
  assert.deepEqual(await def(PAGE, "parentId: banner", 11), [PAGE + ":20"]);
  assert.deepEqual(await def(PAGE, "banner:", 2, 1), [PAGE + ":20"]);
  assert.deepEqual(await def(PAGE, "banner_text: ~", 2), [PAGE + ":25"]);
  assert.deepEqual(await def(SHOP, "{ id: banner_text }", 7), [PAGE + ":25"]);
  // The parent theme's blocks from a child theme; another theme's blocks are not found.
  assert.deepEqual(await def(SHOP, "parentId: page_box", 11), [PAGE + ":15"]);
  assert.deepEqual(await def(SHOP, "id: shop_grid", 5), []);
  assert.deepEqual(await def(PAGE, "parentId: root", 11), []);
  // Other keys of a layout file stay as they were.
  assert.equal(targetAt(SHOP, "optionName: visible", 13).t.kind, "maybeService");
});

test("layouts: blocks of imports follow the namespace and the root", async () => {
  // Inside the import: __x is the import's own block, __root what the import statements give.
  assert.deepEqual(await def(TEASER, "{ id: __title", 8), [TEASER + ":6"]);
  assert.deepEqual(await def(SHOP_TEASER, "siblingId: __title", 13), [TEASER + ":6"]);
  assert.deepEqual(await def(TEASER, "parentId: __root", 11), [PAGE + ":4"]);
  assert.deepEqual(await def(SHOP_TEASER, "parentId: __root", 11), [PAGE + ":4", SHOP + ":3"]);
  assert.match(hover(TEASER, "parentId: __root", 11), /root of import `acme_teaser`: `page_box`/);
  // Outside: "namespace: top" makes __title top_title; without a namespace it is title.
  assert.deepEqual(await def(PAGE, "id: top_title", 5), [TEASER + ":6"]);
  assert.deepEqual(await def(SHOP, "siblingId: title", 12), [TEASER + ":6"]);
  // An import imported by an import: its blocks keep the placeholder, __icon is __badge_icon.
  assert.deepEqual(await def(SHOP_TEASER, "id: __badge_icon", 6), [L + "/base/imports/acme_badge/badge.yml:4"]);
  assert.deepEqual(await def(SHOP_TEASER, "parentId: __subtitle", 12), [SHOP_TEASER + ":4"]);
  assert.match(hover(PAGE, "id: top_title", 5), /added as `__title` \(`acme_teaser`\) in `.*teaser\.yml:6`/);
});

test("layouts: hover on a block id and F12 on its @add list where it is added and used", async () => {
  const h = hover(SHOP, "parentId: page_box", 11);
  assert.match(h, /\*\*layout block\*\* `page_box`/);
  assert.ok(h.includes("added (`container`) in `" + PAGE + ":15`"), h);
  assert.match(hover(SHOP, "id: shop_grid", 5), /not added in theme `shop` → `base`/);
  const uses = [PAGE + ":15", PAGE + ":28", PAGE + ":5", SHOP + ":9"].sort();
  assert.deepEqual(await def(PAGE, "id: page_box", 5), uses);
  assert.deepEqual(await refs(SHOP, "parentId: page_box", 11), uses);
  assert.deepEqual(await def(PAGE, "banner_text:", 2), [PAGE + ":25", PAGE + ":30", PAGE + ":34", SHOP + ":6"].sort());
});

test("layouts: theme.yml parent goes to the theme; hover lists its parents", async () => {
  assert.deepEqual(await def(L + "/shop/theme.yml", "parent: base", 9), [L + "/base/theme.yml:1"]);
  assert.deepEqual(await def(L + "/outlet/theme.yml", "parent: shop", 9), [L + "/shop/theme.yml:1"]);
  const h = hover(L + "/outlet/theme.yml", "parent: shop", 9);
  assert.match(h, /\*\*layout theme\*\* `shop`/);
  assert.ok(h.includes("- `" + L + "/shop/theme.yml`") && h.includes("Parents: `base`"), h);
  assert.deepEqual(await refs(L + "/shop/theme.yml", "parent: base", 9), [L + "/base/theme.yml:1", L + "/shop/theme.yml:2"]);
  assert.equal(targetAt(L + "/shop/theme.yml", "label: Acme", 8).t.kind, "maybeService");
});

test("layouts: Twig block themes go to the block or the block type", async () => {
  assert.deepEqual(await def(PAGE_TWIG, "_banner_widget", 3), [PAGE + ":20"]);
  assert.deepEqual(await def(PAGE_TWIG, "_top_title_widget", 3), [TEASER + ":6"]);
  assert.deepEqual(await def(TEASER_TWIG, "__acme_teaser__title_widget", 5), [TEASER + ":6"]);
  assert.deepEqual(await def(PAGE_TWIG, "acme_banner_widget", 3), [BANNER_TYPE]);
  assert.equal(targetAt(PAGE_TWIG, "block content", 8).t, null);
  assert.equal(targetAt(L + "/base/form.html.twig", "form_row", 2).t, null);
});

test("assets: jsmodules.yml names go to the JS file, through aliases too", async () => {
  assert.deepEqual(index.platformDefs("js.alias", "acme-slider").map((d) => [d.target, d.exact]), [["acmetheme/js/lib/slider", true]]);
  assert.deepEqual(await def(JSMODULES, "- acmetheme/js/app/components/banner-component", 5), [BANNER_JS]);
  assert.deepEqual(await def(JSMODULES, "acme-slider$:", 2), [SLIDER_JS]); // an alias: its target
  assert.deepEqual(await def(JSMODULES, "$: acmetheme/js/lib/slider", 6), [SLIDER_JS]);
  assert.deepEqual(await def(JSMODULES, "acme/old-banner: acmetheme", 20), [BANNER_JS]); // map
  assert.deepEqual(await def(JSMODULES, "    acmetheme/js/lib/slider:", 8), [SLIDER_JS]); // shim
  assert.deepEqual(await def(JSMODULES, "deps: [acme-slider]", 8), [SLIDER_JS]);
  assert.deepEqual(await def(JSMODULES, "- acme-lib/slider", 4), [SLIDER_JS]); // dynamic-imports, a prefix alias
  assert.deepEqual(await def(JSMODULES, "- acmetheme/js/missing", 4), []);
  // The theme's config/jsmodules.yml, with its own alias.
  assert.deepEqual(await def(THEME_JSMODULES, "- acme-banner", 4), [BANNER_JS]);
  assert.match(hover(JSMODULES, "- acme-lib/slider", 4), /\*\*file\*\* `acme-lib\/slider`\n- `.*Resources\/public\/js\/lib\/slider\.js`/);
});

test("assets: assets.yml inputs go to the bundle's public file", async () => {
  const A = T + "/Resources/config/oro/assets.yml";
  assert.deepEqual(await def(A, "bundles/acmetheme/base/scss/main.scss", 10), [MAIN_SCSS]);
  assert.deepEqual(await def(A, "bundles/acmetheme/base/scss/settings.scss", 10), [T + "/Resources/public/base/scss/_settings.scss:1"]); // a partial
  assert.deepEqual(await def(A, "bundles/acmetheme/base/scss/missing.scss", 10), []);
  assert.deepEqual(await def(L + "/base/config/assets.yml", "bundles/acmetheme/base/scss/main.scss", 10), [MAIN_SCSS]);
});

test("assets: module names and bundle paths in Twig and YAML strings", async () => {
  assert.deepEqual(await def(PAGE_TWIG, "acmetheme/js/app/components/banner-component", 5), [BANNER_JS]);
  assert.deepEqual(await def(PAGE_TWIG, "asset('bundles/acmetheme/img/logo.svg", 10), [LOGO]);
  assert.deepEqual(await def(PAGE_TWIG, "'@AcmeThemeBundle/Resources/views", 5), [L + "/base/form.html.twig:1"]);
  assert.deepEqual(await def(PAGE, "module: acmetheme/js", 12), [BANNER_JS]);
  assert.deepEqual(await def(PAGE, "logo: '@AcmeThemeBundle/Resources/public", 10), [LOGO]);
  assert.deepEqual(await def(L + "/base/theme.yml", "logo: bundles/acmetheme", 8), [LOGO]);
  // A name without a slash is not claimed outside jsmodules.yml.
  assert.equal(targetAt(PAGE_TWIG, "'acme-slider'", 3).t, null);
});

test("assets: a service, parameter, route or template of the same name keeps the string", () => {
  const fake = (svc) => Object.assign(Object.create(index), { service: () => (svc ? [{}] : []) });
  const text = "module: acmetheme/js/lib/slider", pos = { line: 0, character: 12 };
  const base = { kind: "maybeService", id: "acmetheme/js/lib/slider" };
  assert.equal(platform.target("yaml", text, pos, "/p/x.yml", fake(false), base).kind, "oro.file");
  assert.equal(platform.target("yaml", text, pos, "/p/x.yml", fake(true), base), null);
  assert.equal(platform.target("yaml", text, pos, "/p/x.yml", fake(false), { kind: "class", name: "A\\B" }), null);
  assert.equal(platform.target("php", text, pos, "/p/x.php", fake(false), base), null);
});

test("layouts: yaml and twig servers", async () => {
  const root = index.root;
  const yaml = new Client(runServerResolver("tabhan-oro.yaml", root), root);
  const twig = new Client(runServerResolver("tabhan-oro.twig", root), root);
  try {
    await Promise.all([yaml.initialize(), twig.initialize()]);
    for (const f of [PAGE, SHOP, JSMODULES]) yaml.open(f, "yaml");
    twig.open(PAGE_TWIG, "twig");
    const d = async (c, rel, needle, off, n) => places(root, await c.request("textDocument/definition", c.at(rel, needle, off, n))).sort();
    const h = async (c, rel, needle, off, n) => (await c.request("textDocument/hover", c.at(rel, needle, off, n))).contents.value;
    assert.deepEqual(await d(yaml, SHOP, "parentId: page_box", 11), [PAGE + ":15"]);
    assert.deepEqual(await d(yaml, SHOP, "- acme_teaser", 3), [TEASER + ":1", SHOP_TEASER + ":1"]);
    assert.deepEqual(await d(yaml, PAGE, "blockType: acme_banner", 12), [BANNER_TYPE]);
    assert.deepEqual(await d(yaml, PAGE, "themes: 'layout.html.twig'", 10), [PAGE_TWIG + ":1"]);
    assert.deepEqual(await d(yaml, JSMODULES, "- acme-lib/slider", 4), [SLIDER_JS]);
    assert.match(await h(yaml, SHOP, "parentId: page_box", 11), /added \(`container`\) in/);
    const r = places(root, await yaml.request("textDocument/references", { ...yaml.at(SHOP, "parentId: page_box", 11), context: { includeDeclaration: true } })).sort();
    assert.deepEqual(r, [PAGE + ":15", PAGE + ":28", PAGE + ":5", SHOP + ":9"].sort());
    // An unsaved edit of an open layout file is seen.
    const text = readFileSync(join(root, SHOP), "utf8").replace("id: shop_note", "id: page_box");
    yaml.send({ method: "textDocument/didChange", params: { textDocument: { uri: yaml.uri(SHOP), version: 2 }, contentChanges: [{ text }] } });
    assert.deepEqual(await d(yaml, SHOP, "parentId: page_box", 11), [PAGE + ":15", SHOP + ":8"]);
    assert.deepEqual(await d(twig, PAGE_TWIG, "_banner_widget", 3), [PAGE + ":20"]);
    assert.deepEqual(await d(twig, PAGE_TWIG, "asset('bundles/acmetheme/img/logo.svg", 10), [LOGO]);
    assert.deepEqual(await d(twig, PAGE_TWIG, "acmetheme/js/app/components/banner-component", 5), [BANNER_JS]);
  } finally { yaml.kill(); twig.kill(); }
});

test("assets: bundle paths never leave the bundle", () => {
  const assets = require("../src/server/assets.js");
  const index = { root: "/nowhere", bundles: [], bundleDir: () => null };
  assert.equal(assets.bundleFile(index, "bundles/acmetheme/../../../../../../etc/passwd"), null);
  assert.equal(assets.bundleFile(index, "@AcmeThemeBundle/../../etc/passwd"), null);
});
