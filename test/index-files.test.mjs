// The plugin's side of Rebuild Index and the index files: the answer files, the connection,
// the cache of made items, and the pickers' items.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileCache, hostOf, isMissing, parseDone, reaches, serversLikely } from "../plugin/reindex.mjs";
import { classItems, declarationLine } from "../plugin/classes.mjs";
import { routeItems } from "../plugin/lists.mjs";

test("reindex.done: the token alone, ok, or fail with the message", () => {
  assert.deepEqual(parseDone("1700000000000\n"), { token: "1700000000000", ok: true, message: "" });
  assert.deepEqual(parseDone("1700000000000 ok"), { token: "1700000000000", ok: true, message: "" });
  assert.deepEqual(parseDone("1700000000000 fail cannot read config/services.yaml: EACCES\n"),
    { token: "1700000000000", ok: false, message: "cannot read config/services.yaml: EACCES" });
  assert.deepEqual(parseDone("17 fail"), { token: "17", ok: false, message: "" });
  assert.equal(parseDone(""), null);
  assert.equal(parseDone(null), null);
});

test("a token is answered by itself or by a later one", () => {
  assert.ok(reaches("1700000000000", "1700000000000"));
  assert.ok(reaches("1700000000005\n", "1700000000000"), "a build asked later covers this one");
  assert.ok(!reaches("1699999999999", "1700000000000"), "an older answer is not for this build");
  assert.ok(reaches("token-1", "token-1"));
  assert.ok(!reaches("token-2", "token-1"));
  assert.ok(!reaches("", "1") && !reaches(null, "1"));
});

test("a missing file is told from a machine that does not answer", () => {
  assert.ok(isMissing(new Error("open /ssh:box/p/.mayoi/x/reindex.done: file does not exist")));
  assert.ok(isMissing("open /p/reindex.done: no such file or directory"));
  assert.ok(isMissing("cat: /p/x: No such file or directory"));
  assert.ok(!isMissing(new Error("ssh: connect to host box port 22: Connection refused")));
  assert.ok(!isMissing(new Error("exit status 255")));
  assert.equal(hostOf("/ssh:me@box/home/me/app"), "me@box");
  assert.equal(hostOf("/wsl:Ubuntu/home/me"), "Ubuntu");
  assert.equal(hostOf("/home/me/app"), "");
  assert.equal(hostOf(""), "");
});

test("a server is expected once a file of its language was opened", () => {
  const languages = ["php", "yaml", "xml", "twig", "javascript"];
  assert.ok(!serversLikely(new Set(), languages));
  assert.ok(!serversLikely(new Set(["markdown", "json"]), languages));
  assert.ok(serversLikely(new Set(["markdown", "yaml"]), languages));
});

test("made items are kept while the file is the same, the largest budget first to go", () => {
  const c = fileCache(100);
  const st = (mtime, size) => ({ mtime, size });
  c.set("a", st(1, 40), "A");
  c.set("b", st(1, 40), "B");
  assert.equal(c.get("a", st(1, 40)), "A");
  assert.equal(c.get("a", st(2, 40)), undefined, "the file changed");
  assert.equal(c.get("a", st(1, 41)), undefined);
  assert.equal(c.get("a", null), undefined);
  assert.equal(c.get("x", st(1, 1)), undefined);
  c.get("a", st(1, 40)); // a was used last: b goes first
  c.set("c", st(1, 40), "C");
  assert.deepEqual(c.keys(), ["a", "c"]);
  c.set("huge", st(1, 500), "H");
  assert.deepEqual(c.keys(), ["huge"], "the newest stays even over the budget");
  c.set("huge", st(2, 10), "H2");
  assert.equal(c.get("huge", st(2, 10)), "H2");
});

test("class items: label and file only, in slices", async () => {
  const data = { psr4: [["App\\", "src", ["Entity/User", "Kernel"]], ["Acme\\", "vendor/acme/src", ["Tool"]]], map: [["Old_Thing", "lib/Old/Thing.php"]] };
  let pauses = 0;
  const items = await classItems(data, async () => { pauses++; });
  assert.deepEqual(items, [
    { label: "App\\Entity\\User", description: "src/Entity/User.php" },
    { label: "App\\Kernel", description: "src/Kernel.php" },
    { label: "Acme\\Tool", description: "vendor/acme/src/Tool.php" },
    { label: "Old_Thing", description: "lib/Old/Thing.php" },
  ]);
  assert.equal(pauses, 0);
  const many = { psr4: Array.from({ length: 30 }, (_, g) => ["P" + g + "\\", "d" + g, Array.from({ length: 500 }, (_, i) => "C" + i)]), map: [] };
  assert.equal((await classItems(many, async () => { pauses++; })).length, 15000);
  assert.equal(pauses, 3, "a pause every 5000 classes");
  assert.deepEqual(await classItems(null), []);
});

test("the declaration line, found in one search", () => {
  const src = "<?php\n\nnamespace App;\n\n   // class Fake in a comment line is not at the line start\n\nabstract class Base {}\n\nfinal class Thing extends Base\n{\n}\n";
  assert.equal(declarationLine(src, "App\\Thing"), 9);
  assert.equal(declarationLine(src, "App\\Base"), 7);
  assert.equal(declarationLine(src, "App\\Missing"), 7, "the first declaration when the name is not there");
  assert.equal(declarationLine("<?php\ninterface A {}\ntrait B {}\nenum C: string {}\n", "C"), 4);
  assert.equal(declarationLine("<?php\r\n\r\nclass Win {}\r\n", "Win"), 3);
  assert.equal(declarationLine("", "X"), 1);
});

test("route items: name, methods and path, controller, and the place", () => {
  assert.deepEqual(routeItems([{ name: "app_home", path: "/", methods: ["GET", "HEAD"], controller: "App\\C::home", file: "src/C.php", line: 11 },
    { name: "x", path: "/x", methods: [], controller: "", file: "config/routes.yaml", line: 0 }]), [
    { label: "app_home", description: "GET|HEAD /", detail: "App\\C::home", file: "src/C.php", line: 11 },
    { label: "x", description: "/x", detail: "", file: "config/routes.yaml", line: 0 },
  ]);
  assert.deepEqual(routeItems(null), []);
});
