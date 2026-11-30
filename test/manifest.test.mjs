import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "../scripts/build.mjs";
import { repo } from "./helpers.mjs";

const manifest = JSON.parse(readFileSync(join(repo, "plugin.json"), "utf8"));

test("plugin.json embeds the current src/resolve.js (run node scripts/build.mjs)", () => {
  assert.equal(readFileSync(join(repo, "plugin.json"), "utf8"), build());
});

test("manifest declares the PHP server with resolve and install hint", () => {
  assert.equal(manifest.name, "tabhan-php");
  const [s] = manifest.contributes.languageServers;
  assert.deepEqual(s.languages, ["php"]);
  assert.equal(s.command, undefined, "command and resolve are exclusive");
  assert.equal(s.resolve.command, "sh");
  assert.equal(s.install, "npm install -g intelephense");
  for (const a of s.resolve.args) assert.ok(!a.includes("${"), "Mayoi would substitute ${...}");
});

test("settings have valid types and defaults", () => {
  const types = { string: "string", number: "number", boolean: "boolean", array: "object" };
  for (const [k, v] of Object.entries(manifest.contributes.settings)) {
    assert.ok(types[v.type], k + " type");
    assert.equal(typeof v.default, types[v.type], k + " default");
    assert.ok(v.description, k + " description");
  }
});
