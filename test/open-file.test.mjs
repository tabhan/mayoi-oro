// Open File and the program check, run as commands against a stand-in for Mayoi (test/mayoi.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixtureRepo } from "./helpers.mjs";
import { canRun, load, mayoi } from "./mayoi.mjs";

const opts = { skip: canRun ? false : "this node cannot run .ts files" };
const plugin = canRun ? await load(new URL("../plugin/main.ts", import.meta.url).href) : null;
const labels = (items) => items.map((i) => i.label);
const lists = () => mayoi.runs.filter((r) => r.command === "sh" && /ls-files/.test(r.args[1])).map((r) => r.args[4]);

test("Open File: lists once, shows every file, opens the choice", opts, async () => {
  const root = fixtureRepo();
  mayoi.reset(root);
  mayoi.settings = { openFileExcludes: ["var"] };
  mayoi.answers.push((items) => labels(items).indexOf("vendor/acme/lib/src/Tool.php"));
  await plugin.openFile();
  assert.deepEqual(mayoi.failures, []);
  assert.deepEqual(labels(mayoi.picks[0].items), [".gitignore", "composer.json", "src/App/Main.php", "src/Lib/Greeter.php", "vendor/acme/lib/src/Tool.php"]);
  assert.deepEqual(mayoi.opened, [{ path: "vendor/acme/lib/src/Tool.php", line: undefined }]);
  assert.deepEqual(lists(), ["project vendor"]);
  assert.deepEqual(mayoi.progress, ["Listing the folder's files…"]);
  assert.ok(mayoi.logs.some((l) => /^Open File: 5 files; list \d+ ms, items \d+ ms, hand-off \d+ ms; \d+ ms$/.test(l)), mayoi.logs.join("\n"));

  // Again: the list is kept (no run, no spinner), and the files opened last come first.
  await mayoi.emit("editor.open", { path: root + "/src/Lib/Greeter.php", language: "php" });
  await mayoi.emit("editor.focus", { path: root + "/vendor/acme/lib/src/Tool.php", language: "php" });
  mayoi.answers.push(() => undefined);
  await plugin.openFile();
  assert.deepEqual(labels(mayoi.picks[1].items), ["vendor/acme/lib/src/Tool.php", "src/Lib/Greeter.php", ".gitignore", "composer.json", "src/App/Main.php"]);
  assert.deepEqual(lists(), ["project vendor"]);
  assert.equal(mayoi.progress.length, 1);

  // Going back to the file on top stores nothing; another file does.
  const writes = mayoi.storageWrites;
  await mayoi.emit("editor.focus", { path: root + "/vendor/acme/lib/src/Tool.php", language: "php" });
  await mayoi.emit("editor.open", { path: "/elsewhere/x.php", language: "php" });
  assert.equal(mayoi.storageWrites, writes);
  await mayoi.emit("editor.focus", { path: root + "/src/App/Main.php", language: "php" });
  assert.equal(mayoi.storageWrites, writes + 1);
  assert.deepEqual(JSON.parse(mayoi.stored.get("recentFiles")), ["src/App/Main.php", "vendor/acme/lib/src/Tool.php", "src/Lib/Greeter.php"]);
});

test("Open File: a changed exclude setting lists again; Refresh lists everything", opts, async () => {
  const root = fixtureRepo();
  mayoi.reset(root);
  mayoi.answers.push(() => undefined, () => undefined, () => undefined);
  await plugin.openFile();
  mayoi.settings = { openFileExcludes: ["vendor/acme"] };
  await plugin.openFile();
  assert.deepEqual(labels(mayoi.picks[1].items), [".gitignore", "composer.json", "src/App/Main.php", "src/Lib/Greeter.php"]);
  writeFileSync(join(root, "new.php"), "<?php\n");
  rmSync(join(root, "src/Lib/Greeter.php"));
  await plugin.refreshFiles();
  await plugin.openFile();
  assert.deepEqual(labels(mayoi.picks[2].items), [".gitignore", "composer.json", "new.php", "src/App/Main.php"]);
  assert.deepEqual(lists(), ["project vendor", "project vendor", "project vendor"]);
});

test("Open File: no folder, and a listing that fails, say so", opts, async () => {
  mayoi.reset("");
  await plugin.openFile();
  assert.deepEqual(mayoi.failures, ["No folder is open"]);
  mayoi.reset(fixtureRepo());
  mayoi.down = true;
  await plugin.openFile();
  assert.equal(mayoi.failures.length, 1);
  assert.match(mayoi.failures[0], /Connection timed out/);
  assert.equal(mayoi.picks.length, 0);
});

test("the program check runs unasked only in Composer projects, or for an opened file's language", opts, async () => {
  const checks = () => mayoi.runs.filter((r) => r.command === "sh" && r.args.some((a) => /accessSync/.test(a))).length;
  // No composer.json: opening the folder and a Markdown file checks nothing; a PHP file does, once.
  const plain = fixtureRepo();
  rmSync(join(plain, "composer.json"));
  mayoi.reset(plain);
  mayoi.settings = { path: "no-such-intelephense-for-the-test" };
  await mayoi.emit("workspace.changed", { root: plain });
  await mayoi.emit("editor.open", { path: plain + "/README.md", language: "markdown" });
  await plugin.checkPrograms();
  assert.equal(checks(), 0);
  await mayoi.emit("editor.open", { path: plain + "/src/App/Main.php", language: "php" });
  await plugin.checkPrograms(false, "php");
  assert.equal(checks(), 1);
  assert.equal(mayoi.notes.length, 1);
  assert.match(mayoi.notes[0], /Intelephense was not found as no-such-intelephense-for-the-test/);
  assert.deepEqual(plugin.openedLanguages(plain), new Set(["markdown", "php"]));

  // A Composer project is checked as it opens; the unanswered notification is counted after it showed.
  const project = fixtureRepo();
  mayoi.reset(project);
  mayoi.settings = { path: "no-such-intelephense-for-the-test" };
  await mayoi.emit("workspace.changed", { root: project });
  await plugin.checkPrograms();
  assert.equal(checks(), 1);
  assert.equal(mayoi.notes.length, 1);
  assert.deepEqual(JSON.parse(mayoi.stored.get("missingProgramsPrompts")), { "no-such-intelephense-for-the-test": 1 });
  // Not again while the plugin runs; the command always looks.
  await mayoi.emit("workspace.changed", { root: project });
  await plugin.checkPrograms();
  assert.equal(checks(), 1);
  await plugin.checkPrograms(true);
  assert.equal(checks(), 2);
  assert.equal(mayoi.notes.length, 2);
  assert.deepEqual(JSON.parse(mayoi.stored.get("missingProgramsPrompts")), { "no-such-intelephense-for-the-test": 1 }, "asking by hand is not counted");
});
