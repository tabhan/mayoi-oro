// A project in a subfolder is found (never inside installed packages), and a command not for the folder only says why.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { appDirs } from "../plugin/apps.mjs";
import { canRun, load, mayoi, workspace } from "./mayoi.mjs";

const opts = { skip: canRun ? false : "this node cannot run .ts files" };
if (canRun) await load(new URL("../plugin/symfony.ts", import.meta.url).href);

function folder(t, files) {
  const root = mkdtempSync(join(tmpdir(), "tabhan-app-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const f of files) {
    mkdirSync(join(root, dirname(f)), { recursive: true });
    writeFileSync(join(root, f), "{}");
  }
  return root;
}

test("composer.json is found in a subfolder, not in vendor or node_modules", async (t) => {
  mayoi.reset(folder(t, ["apps/shop/composer.json", "vendor/a/b/composer.json", "node_modules/x/composer.json"]));
  assert.deepEqual(await appDirs(workspace, mayoi.root, "composer.json"), ["apps/shop"]);
  mayoi.reset(folder(t, ["vendor/a/composer.json", "package.json"]));
  assert.deepEqual(await appDirs(workspace, mayoi.root, "composer.json"), []);
});

test("without PHP no command shows a box, asks or stores anything", opts, async (t) => {
  mayoi.reset(folder(t, ["package.json"]));
  for (const c of ["openFile", "refreshFiles", "installServers"]) await mayoi.run("tabhan-symfony." + c);
  // The only process is the detection (the resolver asked whose folder it is).
  assert.deepEqual(mayoi.runs.filter((r) => !r.args.includes("detect")), []);
  assert.equal(mayoi.picks.length + mayoi.progress.length + mayoi.storageWrites, 0);
  assert.equal(mayoi.notes.length, 3);
  for (const n of mayoi.notes) assert.match(n, /needs a Symfony project/);
});
