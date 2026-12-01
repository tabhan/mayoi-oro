// js.json, the file tabhan-typescript reads: bundles by the short name assets.js resolves
// "<short>/..." module names with, the public folder, the aliases of every jsmodules.yml
// and the JavaScript translation domains. Module names still resolve for oro.json and layouts.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fixtureRepo } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const platform = require("../src/server/platform.js");
const assets = require("../src/server/assets.js");
const jsdata = require("../src/server/jsdata.js");

const PUB = "src/Acme/ThemeBundle/Resources/public";
const CFG = "src/Acme/ThemeBundle/Resources/config/oro/jsmodules.yml";
const LAYOUT = "src/Acme/ThemeBundle/Resources/views/layouts/base/config/jsmodules.yml";

let root, index, data;

before(async () => {
  root = fixtureRepo({ name: "oro" });
  mkdirSync(join(root, "public"));
  index = new Index(root);
  await index.build();
  data = await jsdata.build(index);
});

test("js.json: bundles keyed as assets.js derives the module name's first segment", () => {
  assert.equal(data.v, 1);
  assert.equal(data.bundles.acmetheme, join(root, "src/Acme/ThemeBundle"));
  assert.equal(data.bundles.acmeshop, join(root, "src/Acme/ShopBundle"));
  assert.ok(!("AcmeThemeBundle" in data.bundles) && !("acmethemebundle" in data.bundles));
  assert.deepEqual(Object.keys(data.bundles), Object.keys(data.bundles).slice().sort());
  assert.equal(assets.shortName("OroUIBundle"), "oroui");
  assert.equal(data.publicDir, join(root, "public"));
});

test("js.json: every alias of jsmodules.yml, exact ones (name$) without the prefix flag", () => {
  assert.deepEqual(data.aliases, [
    { name: "acme-slider", target: "acmetheme/js/lib/slider", prefix: false, file: CFG, line: 1 },
    { name: "acme-lib", target: "acmetheme/js/lib", prefix: true, file: CFG, line: 2 },
    { name: "acme-banner", target: "acmetheme/js/app/components/banner-component", prefix: false, file: LAYOUT, line: 1 },
  ]);
});

test("js.json: the translation domains of the project, else the default", async () => {
  assert.deepEqual(data.jsDomains, ["jsmessages", "validators", "workflows"]);
  assert.deepEqual(platform.jsData({ ...index, _platform: new Map(), bundles: [], root }).jsDomains, ["jsmessages", "validators"]);
});

test("js.json is written to the storage folder by the index command", async () => {
  const { spawnSync } = await import("node:child_process");
  const { runServerResolver } = await import("./helpers.mjs");
  const r = runServerResolver("tabhan-oro.yaml", root, {});
  const out = spawnSync(r.command, [...r.args.slice(0, -2), "index", root], { cwd: root, encoding: "utf8", env: { ...process.env, ...r.env } });
  assert.equal(out.status, 0, out.stderr);
  const file = JSON.parse(readFileSync(join(root, ".mayoi/tabhan-oro/js.json"), "utf8"));
  assert.deepEqual(file, JSON.parse(JSON.stringify(data)));
});

test("module names still resolve for oro.json and layouts: aliases, public folders, loader prefixes", () => {
  const file = (name) => (assets.moduleFile(index, name) || "").replace(root + "/", "") || null;
  assert.equal(file("acmetheme/js/app/components/banner-component"), PUB + "/js/app/components/banner-component.js");
  assert.equal(file("acme-slider"), PUB + "/js/lib/slider.js");
  assert.equal(file("acme-lib/slider"), PUB + "/js/lib/slider.js");
  assert.equal(file("text!acmetheme/templates/banner.html"), PUB + "/templates/banner.html");
  assert.equal(file("acmetheme/js/missing"), null);
});
