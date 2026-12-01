import { cpSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

export const repo = new URL("..", import.meta.url).pathname;

// A copy of the fixture project as a Git repository with its .gitignore.
// Every fixture copy goes when the test process ends.
const made = [];
process.on("exit", () => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

// A temporary folder, removed with the others when the test process ends.
export function tempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  made.push(dir);
  return dir;
}

export function fixtureRepo({ git = true, name = "project" } = {}) {
  const dir = tempDir("tabhan-symfony-");
  cpSync(join(repo, "test/fixtures", name), dir, { recursive: true });
  renameSync(join(dir, "gitignore.txt"), join(dir, ".gitignore"));
  if (git) {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    execFileSync("git", ["add", "."], { cwd: dir });
  }
  return dir;
}

// Runs tabhan-php's resolver (src/resolve.js) as the upstream tests expect.
export function runResolver(root, settings = {}, env = process.env) {
  const script = readFileSync(join(repo, "src/resolve.js"), "utf8");
  const out = spawnSync("sh", ["-c", readFileSync(join(repo, "src/launch.sh"), "utf8"), "tabhan-php", script], { input: JSON.stringify({ root, settings }), encoding: "utf8", env });
  if (out.status !== 0) throw new Error("resolver failed: " + out.stderr);
  return JSON.parse(out.stdout);
}

// Runs a server's resolver exactly as Mayoi does: sh -c <launch.sh> ... from plugin.json.
export function runServerResolver(id, root, settings = {}, env = process.env) {
  const r = manifestResolve(id);
  const out = spawnSync(r.command, r.args, { input: JSON.stringify({ root, settings }), encoding: "utf8", env });
  if (out.status !== 0) throw new Error("resolver failed: " + out.stderr);
  return JSON.parse(out.stdout);
}

export function manifestResolve(id = "tabhan-symfony.php") {
  return JSON.parse(readFileSync(join(repo, "plugin.json"), "utf8")).contributes.languageServers.find((s) => s.id === id).resolve;
}
