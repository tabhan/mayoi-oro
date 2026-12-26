// An application in a subfolder of the opened one is indexed there, and its files open from the opened folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fixtureRepo, runServerResolver, tempDir } from "./helpers.mjs";
import { canRun, load, mayoi } from "./mayoi.mjs";

const symfony = canRun ? await load(new URL("../plugin/symfony.ts", import.meta.url).href) : null;

function monorepo() {
  const root = tempDir("tabhan-mono-");
  mkdirSync(join(root, "apps"), { recursive: true });
  cpSync(fixtureRepo({ name: "symfony" }), join(root, "apps/shop"), { recursive: true });
  return root;
}

test("the servers index the application's folder and store there", () => {
  const root = monorepo();
  const launch = runServerResolver("tabhan-symfony.yaml", root);
  assert.ok(launch.args.includes(join(root, "apps/shop")));
  assert.ok(existsSync(join(root, "apps/shop/.mayoi")) && !existsSync(join(root, ".mayoi")));
});

test("vendor and node_modules are not walked for an application", () => {
  const root = monorepo();
  mkdirSync(join(root, "vendor"), { recursive: true });
  cpSync(join(root, "apps/shop"), join(root, "vendor/pkg"), { recursive: true });
  rmSync(join(root, "apps"), { recursive: true, force: true });
  assert.ok(!runServerResolver("tabhan-symfony.yaml", root).args.includes(join(root, "vendor/pkg")));
});

test("Go to Route opens the application's file", { skip: canRun ? false : "this node cannot run .ts files" }, async () => {
  const root = monorepo();
  mayoi.reset(root);
  mayoi.answers.push(() => 0);
  await mayoi.run("tabhan-symfony.goToRoute");
  assert.deepEqual(mayoi.failures, []);
  assert.match(mayoi.opened[0].path, /^apps\/shop\//);
  assert.ok(existsSync(join(root, mayoi.opened[0].path)));
});
