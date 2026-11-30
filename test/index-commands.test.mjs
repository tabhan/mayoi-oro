// Rebuild Index and the Go to commands, run against a stand-in for Mayoi (test/mayoi.mjs):
// the build without a server, a server's answers, a dropped connection, and what is read when.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixtureRepo } from "./helpers.mjs";
import { canRun, load, mayoi } from "./mayoi.mjs";
import { PREFIX } from "../plugin/id.mjs";

const opts = { skip: canRun ? false : "this node cannot run .ts files" };
const plugin = canRun ? await load(new URL("../plugin/symfony.ts", import.meta.url).href) : null;
const STORAGE = ".mayoi/" + PREFIX;
const builds = () => mayoi.runs.filter((r) => r.command === "sh" && r.args[4] === "index").length; // the resolver in index mode
const readsOf = (name) => mayoi.reads.filter((p) => p.endsWith("/" + name)).length;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A language server's side of Rebuild Index: answers each new token in reindex.ack, then writes
// reindex.done as done(token) says. stop() ends it.
function fakeServer(root, done, wait = 200) {
  let seen = "";
  const file = (n) => join(root, STORAGE, n);
  const timer = setInterval(() => {
    let token = "";
    try { token = readFileSync(file("reindex"), "utf8").trim(); } catch (e) { return; }
    if (!token || token === seen) return;
    seen = token;
    writeFileSync(file("reindex.ack"), token);
    setTimeout(() => { const text = done(token); if (text !== null) writeFileSync(file("reindex.done"), text); }, wait);
  }, 50);
  return { stop: () => clearInterval(timer) };
}

test("Go to Class in a folder never opened: builds the index at once, opens the class at its declaration", opts, async () => {
  const root = fixtureRepo({ name: "symfony" });
  mayoi.reset(root);
  mayoi.answers.push((items) => items.findIndex((i) => i.label === "App\\Service\\Newsletter"));
  await plugin.goToClass();
  assert.deepEqual(mayoi.failures, []);
  assert.deepEqual(mayoi.progress, ["Indexing the project…"], "no wait for a language server: no file was opened");
  assert.equal(builds(), 1);
  const items = mayoi.picks[0].items;
  assert.ok(items.length > 5);
  for (const i of items) assert.deepEqual(Object.keys(i), ["label", "description"]);
  assert.deepEqual(mayoi.opened, [{ path: "src/Service/Newsletter.php", line: undefined }]);
  assert.deepEqual(mayoi.revealed, [4], "the declaration line, found in the editor's text");
  assert.equal(readsOf("Newsletter.php"), 0, "the file is read by opening it only");
  assert.equal(readsOf("classes.items.json"), 1);
  assert.equal(readsOf("classes.json"), 0, "the items come ready-made");
  assert.ok(mayoi.logs.some((l) => /^index: classes\.items\.json \(\d+ characters\): read \d+ ms, parse \d+ ms, items \d+ ms; \d+ ms$/.test(l)), mayoi.logs.join("\n"));
  assert.ok(mayoi.logs.some((l) => /^Go to Class: \d+ classes; list \d+ ms, hand-off \d+ ms; \d+ ms$/.test(l)), mayoi.logs.join("\n"));

  // Again: nothing is built or read, the same items show.
  mayoi.answers.push(() => undefined);
  await plugin.goToClass();
  assert.equal(builds(), 1);
  assert.equal(readsOf("classes.items.json"), 1);
  assert.deepEqual(mayoi.picks[1].items, items);
  assert.equal(mayoi.opened.length, 1);

  // Without the ready-made file (servers of an older version): made from classes.json.
  rmSync(join(root, STORAGE, "classes.items.json"));
  mayoi.answers.push(() => undefined);
  await plugin.goToClass();
  assert.equal(readsOf("classes.json"), 1);
  assert.deepEqual(mayoi.picks[2].items, items);
  // A ready-made file older than classes.json is not used either.
  writeFileSync(join(root, STORAGE, "classes.items.json"), "[]");
  utimesSync(join(root, STORAGE, "classes.items.json"), new Date(Date.now() - 3600e3), new Date(Date.now() - 3600e3));
  mayoi.answers.push(() => undefined);
  await plugin.goToClass();
  assert.deepEqual(mayoi.picks[3].items, items);
  assert.equal(builds(), 1);
});

test("Rebuild Index twice at once is one build; Go to Route joins a build under way", opts, async () => {
  const root = fixtureRepo({ name: "symfony" });
  mayoi.reset(root);
  mayoi.answers.push((items) => items.findIndex((i) => i.label === "app_home"));
  await Promise.all([plugin.rebuildIndex(), plugin.rebuildIndex(), mayoi.run(PREFIX + ".goToRoute")]);
  assert.deepEqual(mayoi.failures, []);
  assert.equal(builds(), 1);
  assert.deepEqual(mayoi.notes, ["Index rebuilt.", "Index rebuilt."]);
  assert.equal(mayoi.opened.length, 1);
  assert.ok(mayoi.opened[0].line >= 1);
  assert.ok(mayoi.progress.includes("Indexing the project…") && mayoi.progress.includes("Listing the folder's files…"));
  // The next one builds again.
  await plugin.rebuildIndex();
  assert.equal(builds(), 2);
});

test("with a language server: waits for its answer, and reports what reindex.done says", opts, async () => {
  const root = fixtureRepo({ name: "symfony" });
  mayoi.reset(root);
  await plugin.rebuildIndex(); // the storage folder, as after a first use
  await mayoi.emit("editor.open", { path: root + "/config/services.yaml", language: "yaml" });
  const before = builds();

  for (const [done, notes, failures] of [
    [(t) => t + " ok", ["Index rebuilt."], []],
    [(t) => t, ["Index rebuilt."], []], // a server from before the result was written
    [(t) => String(Number(t) + 5) + " ok", ["Index rebuilt."], []], // a later build covers this one
    [(t) => t + " fail cannot read config/services.yaml", [], ["Rebuild Index failed: cannot read config/services.yaml; see Plugins → Show Plugin Log"]],
  ]) {
    mayoi.notes = []; mayoi.failures = []; mayoi.progress = [];
    const server = fakeServer(root, done);
    await plugin.rebuildIndex();
    server.stop();
    assert.deepEqual(mayoi.notes, notes);
    assert.deepEqual(mayoi.failures, failures);
    assert.deepEqual(mayoi.progress.filter((p) => !/files/.test(p)), ["Waiting for the language servers…", "Indexing the project…"]);
    await sleep(5); // the next token is a later millisecond
  }
  assert.equal(builds(), before, "the servers built: the script did not run");
});

test("a dropped connection is not a missing index", opts, async () => {
  // As a command starts: no build is tried, and the message names the host.
  mayoi.reset("/ssh:devbox/srv/app");
  mayoi.down = true;
  await plugin.goToClass();
  assert.deepEqual(mayoi.failures, ["Lost the connection to devbox. Reconnect and run the command again."]);
  assert.equal(mayoi.runs.length, 0);
  assert.equal(mayoi.picks.length, 0);

  // While waiting for the servers: three reads in a row that fail end the wait.
  const root = fixtureRepo({ name: "symfony" });
  mayoi.reset(root);
  await plugin.rebuildIndex();
  await mayoi.emit("editor.open", { path: root + "/src/Kernel.php", language: "php" });
  mayoi.notes = [];
  const server = fakeServer(root, () => { mayoi.down = true; return null; }, 100);
  const started = Date.now();
  await plugin.rebuildIndex();
  server.stop();
  assert.deepEqual(mayoi.notes, []);
  assert.equal(mayoi.failures.length, 1);
  assert.match(mayoi.failures[0], /^Lost the connection to the folder's machine\./);
  assert.ok(Date.now() - started < 10000, "it does not wait out the 120 s");
  mayoi.down = false;
});

test("an absolute storagePath in an SSH folder is refused before anything is read", opts, async () => {
  mayoi.reset(fixtureRepo({ name: "symfony" }));
  mayoi.remote = true;
  mayoi.settings = { storagePath: "/var/cache/x" };
  await plugin.goToClass();
  assert.deepEqual(mayoi.notes, ["Go to Class needs a storagePath relative to the project in SSH folders."]);
  assert.equal(mayoi.reads.length + mayoi.stats.length + mayoi.runs.length, 0);
});
