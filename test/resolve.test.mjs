import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fixtureRepo, runResolver, manifestResolve } from "./helpers.mjs";

const excludes = (r) => r.configuration.intelephense.files.exclude;

test("defaults: storage, maxSize, command", () => {
  const root = fixtureRepo();
  const r = runResolver(root);
  assert.match(r.command, /\/intelephense$/);
  assert.deepEqual(r.args, ["--stdio"]);
  assert.equal(r.initializationOptions.storagePath, join(root, ".mayoi/tabhan-php"));
  assert.equal(r.initializationOptions.licenceKey, undefined);
  assert.equal(r.configuration.intelephense.files.maxSize, 5000000);
  assert.equal(r.configuration.intelephense.environment, undefined);
  assert.ok(existsSync(join(root, ".mayoi/tabhan-php")));
});

test("gitignored folders are excluded, vendor never", () => {
  const root = fixtureRepo();
  const ex = excludes(runResolver(root));
  assert.ok(ex.includes(join(root, "var") + "/**"), ex.join("\n"));
  assert.ok(!ex.some((e) => e.startsWith(join(root, "vendor"))));
  assert.ok(ex.includes("**/node_modules/**"), "keeps Intelephense defaults");
});

test("vendor-dir from composer.json and COMPOSER_VENDOR_DIR", () => {
  const root = fixtureRepo();
  writeFileSync(join(root, ".gitignore"), "/libs/\n/vendor/\n");
  writeFileSync(join(root, "composer.json"), JSON.stringify({ config: { "vendor-dir": "libs" } }));
  let ex = excludes(runResolver(root));
  assert.ok(ex.includes(join(root, "vendor") + "/**"));
  assert.ok(!ex.some((e) => e.startsWith(join(root, "libs"))));
  ex = excludes(runResolver(root, {}, { ...process.env, COMPOSER_VENDOR_DIR: "vendor" }));
  assert.ok(!ex.some((e) => e.startsWith(join(root, "vendor"))));
});

test(".git/info/exclude is honoured and gets the cache folder once", () => {
  const root = fixtureRepo();
  mkdirSync(join(root, "generated"));
  writeFileSync(join(root, "generated/Gen.php"), "<?php\n");
  writeFileSync(join(root, ".git/info/exclude"), "/generated/\n");
  runResolver(root);
  const r = runResolver(root);
  assert.ok(excludes(r).includes(join(root, "generated") + "/**"));
  const lines = readFileSync(join(root, ".git/info/exclude"), "utf8").split("\n");
  assert.equal(lines.filter((l) => l === "/.mayoi/tabhan-php/").length, 1);
});

test("autoExcludeCache false leaves .git/info/exclude alone", () => {
  const root = fixtureRepo();
  runResolver(root, { autoExcludeCache: false });
  assert.ok(!readFileSync(join(root, ".git/info/exclude"), "utf8").includes("tabhan-php"));
});

test("without git: fallback excludes, no error", () => {
  const root = fixtureRepo({ git: false });
  const ex = excludes(runResolver(root));
  assert.ok(ex.includes(join(root, "var/cache") + "/**"));
});

test("settings map to server options", () => {
  const root = fixtureRepo();
  const r = runResolver(root, {
    licenceKey: "KEY", phpVersion: "8.3.0", maxFileSize: 2, useGitignore: false,
    excludes: ["**/x/**"], storagePath: "/tmp/tabhan-php-store", maxMemory: 3072,
  });
  assert.equal(r.initializationOptions.licenceKey, "KEY");
  assert.equal(r.initializationOptions.storagePath, "/tmp/tabhan-php-store");
  assert.equal(r.configuration.intelephense.environment.phpVersion, "8.3.0");
  assert.equal(r.configuration.intelephense.files.maxSize, 2000000);
  assert.ok(excludes(r).includes("**/x/**"));
  assert.ok(!excludes(r).some((e) => e.startsWith(root)));
  assert.match(r.env.NODE_OPTIONS, /--max-old-space-size=3072$/);
  assert.deepEqual(r.args, ["--stdio"]);
});

test("cache exclude is relative to the repository top when the folder is a subdirectory", () => {
  const top = fixtureRepo();
  const root = join(top, "src");
  runResolver(root);
  assert.ok(readFileSync(join(top, ".git/info/exclude"), "utf8").split("\n").includes("/src/.mayoi/tabhan-php/"));
});

test("nvm: works when node is not on the editor's PATH", () => {
  const root = fixtureRepo();
  const r = runResolver(root, {}, { HOME: process.env.HOME, PATH: "/usr/bin:/bin" });
  assert.match(r.command, /\/intelephense$/, "absolute intelephense found next to node");
  assert.ok(r.env.PATH.split(":").some((d) => d.includes("node")), r.env.PATH);
});

test("no node anywhere: clear error", () => {
  const out = spawnSync("sh", ["-c", manifestResolve().args[1], "tabhan-php", ""],
    { env: { HOME: "/nonexistent", PATH: "/usr/bin:/bin" }, encoding: "utf8" });
  assert.equal(out.status, 127);
  assert.match(out.stderr, /node not found/);
});
