import { cpSync, mkdtempSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

export const repo = new URL("..", import.meta.url).pathname;

// A copy of the fixture project as a Git repository with its .gitignore.
export function fixtureRepo({ git = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "tabhan-php-"));
  cpSync(join(repo, "test/fixtures/project"), dir, { recursive: true });
  renameSync(join(dir, "gitignore.txt"), join(dir, ".gitignore"));
  if (git) {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    execFileSync("git", ["add", "."], { cwd: dir });
  }
  return dir;
}

// Runs the resolver exactly as Mayoi does: node -e <script from plugin.json>.
export function runResolver(root, settings = {}, env = process.env) {
  const manifest = JSON.parse(readFileSync(join(repo, "plugin.json"), "utf8"));
  const r = manifest.contributes.languageServers[0].resolve;
  const out = spawnSync(r.command, r.args, { input: JSON.stringify({ root, settings }), encoding: "utf8", env });
  if (out.status !== 0) throw new Error("resolver failed: " + out.stderr);
  return JSON.parse(out.stdout);
}
