// Outside a Symfony project the servers idle or are plain Intelephense, and nothing is written in the folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixtureRepo, repo, runServerResolver, tempDir } from "./helpers.mjs";
import { Client } from "./client.mjs";

const manifest = JSON.parse(readFileSync(join(repo, "plugin.json"), "utf8"));
const folder = (composer) => {
  const root = tempDir("tabhan-other-");
  if (composer !== undefined) writeFileSync(join(root, "composer.json"), composer);
  return root;
};
const PHP = '{ "name": "fixture/tool", "require": { "symfony/console": "*", "monolog/monolog": "*" } }';

test("a folder without Symfony gets no index and no file; its yaml server idles", async () => {
  for (const composer of [undefined, PHP]) {
    const root = folder(composer);
    const before = readdirSync(root);
    for (const s of manifest.contributes.languageServers) {
      const launch = runServerResolver(s.id, root);
      assert.ok(!launch.args.join(" ").includes(root), s.id);
      assert.equal(launch.initializationOptions?.storagePath, undefined, s.id);
    }
    const client = new Client(runServerResolver(manifest.name + ".yaml", root), root);
    try {
      assert.deepEqual((await client.initialize()).capabilities, {});
      assert.equal(await client.request("textDocument/hover", { textDocument: { uri: "file://" + root + "/a.yaml" }, position: { line: 0, character: 0 } }), null);
    } finally { client.kill(); }
    assert.deepEqual(readdirSync(root), before);
  }
});

test("a Symfony application and a bundle are projects", () => {
  for (const composer of [readFileSync(join(fixtureRepo({ name: "symfony" }), "composer.json"), "utf8"),
    '{ "type": "symfony-bundle" }', '{ "require-dev": { "acme/shop-bundle": "*" } }']) {
    const root = folder(composer);
    assert.ok(runServerResolver(manifest.name + ".yaml", root).args.includes(root), composer);
    assert.ok(existsSync(join(root, ".mayoi", manifest.name)));
  }
});
