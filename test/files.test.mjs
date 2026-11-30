// Open File: the listing script and the pick items.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixtureRepo } from "./helpers.mjs";
import { LIST_SCRIPT, excludeEre, fileItems, findLabel, globEre, parseListing, remember, vendorDir } from "../plugin/files.mjs";
import { rmSync, symlinkSync } from "node:fs";

const run = (root, parts = "project vendor", excludes = []) => {
  const r = spawnSync("sh", ["-c", LIST_SCRIPT, "tabhan-php", "vendor", parts, excludeEre(excludes)], { cwd: root, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return parseListing(r.stdout);
};
const labels = (items) => items.map((i) => i.label);
const list = (root, excludes) => { const l = run(root, "project vendor", excludes); return labels(l.project.concat(l.vendor)); };

test("lists Git's files plus the ignored vendor directory, not other ignored folders", () => {
  const root = fixtureRepo();
  writeFileSync(join(root, "untracked.php"), "<?php\n");
  const l = run(root);
  assert.deepEqual(labels(l.project), [".gitignore", "composer.json", "src/App/Main.php", "src/Lib/Greeter.php", "untracked.php"]);
  assert.deepEqual(labels(l.vendor), ["vendor/acme/lib/src/Tool.php"]);
  for (const i of l.project.concat(l.vendor)) assert.deepEqual(Object.keys(i), ["label"], "a pick item and nothing more");
});

test("one list at a time: Git's part alone is what a refresh asks for", () => {
  const root = fixtureRepo();
  const p = run(root, "project");
  assert.deepEqual(labels(p.project), [".gitignore", "composer.json", "src/App/Main.php", "src/Lib/Greeter.php"]);
  assert.equal(p.vendor, undefined);
  const v = run(root, "vendor");
  assert.equal(v.project, undefined);
  assert.deepEqual(labels(v.vendor), ["vendor/acme/lib/src/Tool.php"]);
  assert.equal(v.version, p.version);
});

test("the version changes when Composer installs", () => {
  const root = fixtureRepo();
  const before = run(root, "project").version;
  assert.match(before, /^[\d.]+ [\d.]+$/);
  writeFileSync(join(root, "composer.lock"), "{}\n");
  const locked = run(root, "project").version;
  assert.notEqual(locked, before);
  mkdirSync(join(root, "vendor/composer"), { recursive: true });
  writeFileSync(join(root, "vendor/composer/installed.json"), "{}\n");
  assert.notEqual(run(root, "project").version, locked);
});

test("a vendor directory Git tracks is listed once, as the vendor directory", () => {
  const root = fixtureRepo();
  writeFileSync(join(root, ".gitignore"), "/var/\n");
  spawnSync("git", ["add", "."], { cwd: root });
  const l = run(root);
  assert.ok(!labels(l.project).some((p) => p.startsWith("vendor/")), labels(l.project).join("\n"));
  assert.deepEqual(labels(l.vendor), ["vendor/acme/lib/src/Tool.php"]);
});

test("without Git: a find that skips var and public/media", () => {
  const root = fixtureRepo({ git: false });
  mkdirSync(join(root, "public/media"), { recursive: true });
  writeFileSync(join(root, "public/media/a.jpg"), "");
  writeFileSync(join(root, "public/index.php"), "");
  const l = list(root);
  assert.ok(l.includes("public/index.php") && l.includes("vendor/acme/lib/src/Tool.php"));
  assert.ok(!l.some((p) => p.startsWith("var/") || p.startsWith("public/media/")), l.join("\n"));
  assert.equal(new Set(l).size, l.length, "no duplicates");
});

test("excludes setting: folders and globs, left out by the script", () => {
  const root = fixtureRepo();
  assert.deepEqual(list(root, ["vendor/acme", "src/**/Greeter.php"]), [".gitignore", "composer.json", "src/App/Main.php"]);
  const re = (g) => new RegExp(globEre(g));
  assert.ok(re("public/media/").test("public/media/x/y.png"));
  assert.ok(!re("public/media").test("public/mediax/y.png"));
  assert.ok(re("vendor/**/docs").test("vendor/a/b/docs/x.md") && !re("vendor/**/docs").test("vendor/x/mydocs/y"));
  assert.ok(re("src/*.php").test("src/A.php") && !re("src/*.php").test("src/a/B.php"));
  assert.ok(re("a.b").test("a.b") && !re("a.b").test("axb"));
  assert.equal(excludeEre("not an array"), "");
  assert.equal(excludeEre(["", " "]), "");
  assert.ok(!/\(\?/.test(excludeEre(["a/**/b", "c"])), "grep -E knows no (?: group");
});

test("vendor-dir from composer.json", () => {
  assert.equal(vendorDir('{"config":{"vendor-dir":"./libs/"}}'), "libs");
  assert.equal(vendorDir("not json"), "vendor");
  assert.equal(vendorDir('{"config":{"vendor-dir":"../shared/vendor"}}'), "vendor");
});

test("recent files come first, once; labels are whole paths", () => {
  const item = (label) => ({ label });
  const project = ["a/One.php", "b/Two.php", "web/app.js"].map(item), vendor = ["vendor/x/A.php", "vendor/x/B.php"].map(item);
  assert.deepEqual(labels(fileItems(project, vendor, ["web/app.js", "gone.txt", "vendor/x/A.php", "a/One.php"])),
    ["web/app.js", "vendor/x/A.php", "a/One.php", "b/Two.php", "vendor/x/B.php"]);
  assert.deepEqual(labels(fileItems(project, vendor, [])), ["a/One.php", "b/Two.php", "web/app.js", "vendor/x/A.php", "vendor/x/B.php"]);
  assert.equal(project.length, 3, "the lists themselves stay as they are");
  assert.equal(findLabel(project, "b/Two.php"), 1);
  assert.equal(findLabel(project, "b/Three.php"), -1);
  assert.equal(findLabel([], "x"), -1);
  assert.deepEqual(remember(["a", "b"], "b"), ["b", "a"]);
});

test("the script's order is the one the recent files are searched in", () => {
  const root = fixtureRepo();
  for (const n of ["src/App/Z.php", "src/App/a.php", "src/App/_x.php", "src/App-x.php", "src/Été.php"]) writeFileSync(join(root, n), "");
  const l = run(root);
  for (const part of [l.project, l.vendor]) part.forEach((it, i) => assert.equal(findLabel(part, it.label), i, it.label));
});

test("non-ASCII names, quotes, deleted files and symlinked vendor packages", () => {
  const root = fixtureRepo();
  writeFileSync(join(root, "src/Café.php"), "<?php\n");
  writeFileSync(join(root, "vendor/acme/lib/it's \"q\" \\b & c.txt"), "");
  spawnSync("git", ["add", "."], { cwd: root });
  rmSync(join(root, "src/Lib/Greeter.php"));
  mkdirSync(join(root, "libs/pkg"), { recursive: true });
  writeFileSync(join(root, "libs/pkg/Linked.php"), "<?php\n");
  writeFileSync(join(root, ".gitignore"), "/vendor/\n/var/\n/libs/\n");
  symlinkSync("../../libs/pkg", join(root, "vendor/acme/pkg"));
  const l = list(root);
  assert.ok(l.includes("src/Café.php"), l.join("\n"));
  assert.ok(!l.includes("src/Lib/Greeter.php"));
  assert.ok(l.includes("vendor/acme/pkg/Linked.php"));
  assert.ok(l.includes("vendor/acme/lib/it's \"q\" \\b & c.txt"), l.join("\n"));
});
