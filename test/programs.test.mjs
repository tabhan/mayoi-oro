// The check for the programs the plugin needs (the language servers) and its messages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { LAUNCHER } from "../plugin/launch.mjs";
import { CHECK, asked, forLanguage, missing, missingKey, npmError, report, shouldAsk, wanted } from "../plugin/programs.mjs";
import { tempDir } from "./helpers.mjs";

const PHP = { name: "intelephense", label: "Intelephense", setting: "path", packages: ["intelephense"], what: "PHP", languages: ["php"] };
const JS = { name: "typescript-language-server", label: "typescript-language-server", setting: "javascriptPath",
  packages: ["typescript-language-server", "typescript@5"], what: "JavaScript", languages: ["javascript"] };

function check(names, env = process.env) {
  const r = spawnSync("sh", ["-c", LAUNCHER, "tabhan-php", CHECK, JSON.stringify(names)], { encoding: "utf8", env });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test("check: finds programs in node's folder and on the PATH, as the resolver does", () => {
  const dir = tempDir("tabhan-bin-");
  writeFileSync(join(dir, "fake-server"), "#!/bin/sh\n");
  chmodSync(join(dir, "fake-server"), 0o755);
  writeFileSync(join(dir, "not-executable"), "");
  const env = check(["fake-server", "not-executable", "no-such-program", join(dir, "fake-server"), "/no/such/program", "node"],
    { ...process.env, PATH: dir + ":" + process.env.PATH });
  assert.equal(env.found["fake-server"], join(dir, "fake-server"));
  assert.equal(env.found["not-executable"], null);
  assert.equal(env.found["no-such-program"], null);
  assert.equal(env.found[join(dir, "fake-server")], join(dir, "fake-server"));
  assert.equal(env.found["/no/such/program"], null);
  assert.equal(env.found.node, env.node, "node's own folder comes first");
  assert.equal(dirname(env.npm), dirname(env.node));
  assert.ok(env.host);
});

test("check: node's folder counts when the PATH lacks it", () => {
  const first = check(["npm"]);
  const bare = check(["npm"], { HOME: process.env.HOME, PATH: "/usr/bin:/bin", NVM_DIR: process.env.NVM_DIR || "" });
  if (dirname(bare.node) !== "/usr/bin") assert.equal(bare.found.npm, join(dirname(bare.node), "npm"));
  assert.ok(first.npm);
});

test("wanted: the setting names the program; a custom one is never installed", () => {
  const list = wanted([PHP, JS, PHP], { path: "", javascriptPath: "/opt/tsls" });
  assert.deepEqual(list.map((p) => [p.program, p.custom]), [["intelephense", false], ["/opt/tsls", true]]);
  assert.deepEqual(wanted([PHP], { path: "intelephense" })[0].custom, false);
  assert.deepEqual(missing(list, { intelephense: "/bin/intelephense", "/opt/tsls": null }).map((p) => p.name), ["typescript-language-server"]);
  assert.deepEqual(missing(list, { intelephense: "/x", "/opt/tsls": "/opt/tsls" }), []);
});

test("report: one message for what is missing, and the packages to install", () => {
  const both = wanted([PHP, JS], {});
  assert.deepEqual(report(both, "devbox"), {
    message: "Intelephense and typescript-language-server are not installed on devbox. PHP and JavaScript support needs them.",
    packages: ["intelephense", "typescript-language-server", "typescript@5"],
  });
  assert.deepEqual(report([both[0]], ""), { message: "Intelephense is not installed. PHP support needs it.", packages: ["intelephense"] });
  const custom = wanted([PHP, JS], { path: "no-such-intelephense" });
  assert.deepEqual(report(missing(custom, {}), "devbox"), {
    message: "typescript-language-server is not installed on devbox. JavaScript support needs it."
      + " Intelephense was not found as no-such-intelephense (the path setting).",
    packages: ["typescript-language-server", "typescript@5"],
  });
  assert.deepEqual(report([custom[0]], "devbox"), { message: "Intelephense was not found as no-such-intelephense (the path setting) on devbox.", packages: [] });
  assert.notEqual(missingKey(both), missingKey([both[0]]));
  assert.equal(missingKey(both), missingKey(both.slice().reverse()));
});

test("npmError: the lines that say what went wrong", () => {
  const err = "npm warn deprecated x\nnpm error code EACCES\nnpm error syscall mkdir\nnpm error path /usr/lib/node_modules/x\n"
    + "npm error A complete log of this run can be found in: /home/u/.npm/_logs/1-debug-0.log\n";
  assert.equal(npmError(err, ""), "npm error code EACCES npm error syscall mkdir npm error path /usr/lib/node_modules/x");
  assert.equal(npmError("", ""), "npm failed");
});

test("forLanguage: the programs that serve a file's language", () => {
  assert.deepEqual(forLanguage([PHP, JS], "javascript"), [JS]);
  assert.deepEqual(forLanguage([PHP, JS], "markdown"), []);
  assert.deepEqual(forLanguage([PHP, JS], ""), [PHP, JS]);
});

test("an unanswered notification comes back, three times in all", () => {
  const key = missingKey(wanted([PHP], {}));
  let stored; // nothing kept yet
  assert.ok(shouldAsk(stored, key));
  for (let i = 0; i < 3; i++) {
    assert.ok(shouldAsk(stored, key), "time " + (i + 1));
    stored = asked(stored, key);
  }
  assert.ok(!shouldAsk(stored, key));
  // Other missing programs are another question; what an older version kept (a string) asks again.
  assert.ok(shouldAsk(stored, missingKey(wanted([PHP, JS], {}))));
  assert.ok(shouldAsk("intelephense", "intelephense"));
  assert.deepEqual(asked("intelephense", "a"), { a: 1 });
  assert.ok(shouldAsk({}, key));
});
