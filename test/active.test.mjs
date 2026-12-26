// The setting "active": the folder's .mayoi/settings.json turns the plugin on or off without a new install.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chosen } from "../plugin/active.mjs";
import { fixtureRepo, repo, runServerResolver, tempDir } from "./helpers.mjs";
import { canRun, load, mayoi } from "./mayoi.mjs";

const manifest = JSON.parse(readFileSync(join(repo, "plugin.json"), "utf8"));
const NAME = manifest.name;
const choose = (root, active) => {
  mkdirSync(join(root, ".mayoi"), { recursive: true });
  writeFileSync(join(root, ".mayoi/settings.json"), JSON.stringify({ plugins: { [NAME]: { active } } }));
};

test("the folder's file goes before the person's setting; anything else is automatic", () => {
  const file = (active) => JSON.stringify({ plugins: { p: { active } } });
  assert.equal(chosen("", undefined, "p"), "automatic");
  assert.equal(chosen("", "off", "p"), "off");
  assert.equal(chosen(file("on"), "off", "p"), "on");
  assert.equal(chosen(file("automatic"), "off", "p"), "automatic");
  assert.equal(chosen("not json", "on", "p"), "on");
});

test("off: every server idles and writes nothing; on: a folder without Symfony is indexed", () => {
  const root = fixtureRepo({ name: "symfony" });
  choose(root, "off");
  for (const s of manifest.contributes.languageServers) assert.equal(runServerResolver(s.id, root).args[0], "-e", s.id);
  assert.ok(!existsSync(join(root, ".mayoi", NAME)));
  const other = tempDir("tabhan-on-");
  assert.ok(!runServerResolver(NAME + ".yaml", other).args.includes(other));
  choose(other, "on");
  assert.ok(runServerResolver(NAME + ".yaml", other).args.includes(other));
});

const symfony = canRun ? await load(new URL("../plugin/symfony.ts", import.meta.url).href) : null;

test("off: the commands say why, nothing is noted or written", { skip: canRun ? false : "this node cannot run .ts files" }, async () => {
  const root = fixtureRepo({ name: "symfony" });
  choose(root, "off");
  mayoi.reset(root);
  await mayoi.emit("editor.open", { path: root + "/src/Kernel.php", language: "php" });
  assert.equal(await symfony.storageDir("Rebuild Index"), null);
  await mayoi.run(NAME + ".openFile");
  assert.equal(mayoi.storageWrites, 0);
  assert.equal(mayoi.picks.length, 0);
  assert.equal(mayoi.runs.length, 0);
  assert.match(mayoi.notes.join(), new RegExp("plugins\\." + NAME + "\\.active"));
});

test("shared keys: handed to the plugin the folder is for, taken only when it is this one's, never handed on",
  { skip: canRun ? false : "this node cannot run .ts files" }, async () => {
    const { commands } = await import("./mayoi.mjs");
    const got = [];
    const others = ["openFile", "rebuildIndex"].map((c) => commands.register("tabhan-typescript." + c, (arg) => { got.push(c + " " + arg); return true; }));
    try {
      mayoi.reset(tempDir("tabhan-js-"));
      await mayoi.run(NAME + ".openFile");
      await mayoi.run(NAME + ".rebuildIndex");
      assert.deepEqual(got, ["openFile handoff", "rebuildIndex handoff"]);
      assert.equal(mayoi.picks.length + mayoi.notes.length + mayoi.storageWrites, 0);
      assert.equal(await mayoi.run(NAME + ".openFile", "handoff"), false);
      assert.equal(await mayoi.run(NAME + ".rebuildIndex", "handoff"), false);
      assert.equal(got.length, 2);
      mayoi.reset(fixtureRepo({ name: "symfony" }));
      mayoi.answers.push(() => undefined);
      assert.equal(await mayoi.run(NAME + ".openFile", "handoff"), true);
      assert.equal(mayoi.picks.length, 1);
    } finally { for (const d of others) d.dispose(); }
    mayoi.reset(tempDir("tabhan-js-"));
    await mayoi.run(NAME + ".rebuildIndex"); // no other plugin: it says why
    assert.match(mayoi.notes.join(), /needs a Symfony project/);
  });
