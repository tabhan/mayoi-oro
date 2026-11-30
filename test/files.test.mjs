// Open File / Open PHP Class: the listing script and the pick items.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixtureRepo } from "./helpers.mjs";
import { LIST_SCRIPT, classItems, classLine, fileItems, globRe, parseList, remember, vendorDir } from "../plugin/files.mjs";

const list = (root, excludes) => {
  const r = spawnSync("sh", ["-c", LIST_SCRIPT, "tabhan-php", "vendor"], { cwd: root, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return parseList(r.stdout, excludes).sort();
};

test("lists Git's files plus the ignored vendor directory, not other ignored folders", () => {
  const root = fixtureRepo();
  writeFileSync(join(root, "untracked.php"), "<?php\n");
  assert.deepEqual(list(root), [".gitignore", "composer.json", "src/App/Main.php", "src/Lib/Greeter.php",
    "untracked.php", "vendor/acme/lib/src/Tool.php"]);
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

test("excludes setting: folders and globs", () => {
  const root = fixtureRepo();
  assert.deepEqual(list(root, ["vendor/acme", "src/**/Greeter.php"]), [".gitignore", "composer.json", "src/App/Main.php"]);
  assert.ok(globRe("public/media/").test("public/media/x/y.png"));
  assert.ok(!globRe("public/media").test("public/mediax/y.png"));
});

test("vendor-dir from composer.json", () => {
  assert.equal(vendorDir('{"config":{"vendor-dir":"./libs/"}}'), "libs");
  assert.equal(vendorDir("not json"), "vendor");
});

test("recent files come first; class items skip vendor tests and non-class names", () => {
  const paths = ["a/One.php", "b/Two.php", "vendor/x/tests/T.php", "vendor/x/src/Tool.php", "web/app.js", "src/helpers.php"];
  assert.deepEqual(fileItems(paths, ["web/app.js", "gone.txt"]).map((i) => i.path).slice(0, 2), ["web/app.js", "a/One.php"]);
  assert.deepEqual(classItems(paths, "vendor", []).map((i) => i.label), ["One", "Two", "Tool"]);
  assert.deepEqual(remember(["a", "b"], "b"), ["b", "a"]);
});

test("class line skips comments", () => {
  assert.equal(classLine("<?php\n/** class Tool here */\nfinal class Tool\n{\n}", "Tool"), 3);
  assert.equal(classLine("<?php\n", "Tool"), 0);
});
