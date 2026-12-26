// A machine without sh (Windows): the manifest's localResolve, the node twin of the listing script, and
// the runner that falls back from sh to node.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join, isAbsolute } from "node:path";
import { fixtureRepo, repo, runServerResolver } from "./helpers.mjs";
import { localFiles } from "../scripts/build.mjs";
import { LIST_NODE, LIST_SCRIPT, excludeEre } from "../plugin/files.mjs";
import { LAUNCHER, RESOLVER, resolverArgs } from "../plugin/launch.mjs";
import { WINDOWS_NODE, createRunner, missingProgram } from "../plugin/node.mjs";

const manifest = JSON.parse(readFileSync(join(repo, "plugin.json"), "utf8"));

test("every language server has a localResolve script inside the plugin, and keeps resolve for SSH", () => {
  for (const s of manifest.contributes.languageServers) {
    assert.equal(s.localResolve.command, "node");
    const script = s.localResolve.script;
    assert.ok(!isAbsolute(script) && !script.startsWith("/") && !script.includes("\\") && !script.includes(":") && !script.split("/").includes(".."), script);
    assert.ok(existsSync(join(repo, script)), script + " exists");
    assert.equal(script, "src/local/" + s.id.split(".").pop() + ".cjs");
    assert.equal(s.resolve.command, "sh", "SSH folders keep the sh launcher");
    for (const a of [s.localResolve.command, script]) assert.ok(!a.includes("${"));
  }
});

test("src/local is current (run node scripts/build.mjs)", () => {
  for (const [file, text] of Object.entries(localFiles())) assert.equal(readFileSync(join(repo, file), "utf8"), text, file);
});

test("localResolve: node <script> with the resolver's stdin prints the same launch as resolve", () => {
  const root = fixtureRepo({ name: "symfony" });
  for (const s of manifest.contributes.languageServers) {
    const r = spawnSync(s.localResolve.command, [join(repo, s.localResolve.script)], { cwd: root, input: JSON.stringify({ root, settings: {} }), encoding: "utf8" });
    assert.equal(r.status, 0, s.id + ": " + r.stderr);
    const local = JSON.parse(r.stdout);
    assert.ok(local.command, s.id);
    assert.deepEqual(local, runServerResolver(s.id, root), s.id);
    if (s.id.endsWith(".yaml")) assert.equal(local.args[3], s.id.split(".").pop(), "the stub sets the mode");
  }
});

const list = (script, root, parts, excludes) => {
  const common = ["vendor", parts, excludeEre(excludes)];
  const r = script === "sh" ? spawnSync("sh", ["-c", LIST_SCRIPT, "tabhan-php", ...common], { cwd: root, encoding: "utf8" })
    : spawnSync(process.execPath, ["-e", LIST_NODE, ...common], { cwd: root, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test("the node listing prints what the sh listing prints", () => {
  for (const git of [true, false]) {
    const root = fixtureRepo({ git });
    writeFileSync(join(root, "untracked.php"), "<?php\n");
    writeFileSync(join(root, "we\"ird\\name.php"), "<?php\n");
    mkdirSync(join(root, "var/cache"), { recursive: true });
    writeFileSync(join(root, "var/cache/x.php"), "");
    mkdirSync(join(root, "vendor/acme/lib/node_modules/x"), { recursive: true });
    writeFileSync(join(root, "vendor/acme/lib/node_modules/x/a.php"), "");
    writeFileSync(join(root, "vendor/acme/lib/Ünï.php"), "");
    symlinkSync(join(root, "vendor/acme/lib/src"), join(root, "vendor/linked"));
    symlinkSync(join(root, "vendor"), join(root, "vendor/acme/loop"));
    for (const excludes of [[], ["src/Lib", "**/*.json"]]) {
      for (const parts of ["project vendor", "project", "vendor"]) {
        assert.deepEqual(list("node", root, parts, excludes), list("sh", root, parts, excludes), JSON.stringify({ git, parts, excludes }));
      }
    }
  }
});

// A process.run that behaves like Mayoi's on a machine without sh: a program it cannot start rejects.
function fake({ sh = false, node = "node", cmd = {}, real = false } = {}) {
  const calls = [];
  const run = async (command, args, opts = {}) => {
    calls.push([command, args, opts]);
    if (command === "sh") {
      if (!sh) throw new Error('exec: "sh": executable file not found in %PATH%');
      return sh(args, opts);
    }
    if (command === "cmd") {
      const name = args[3].replace(/%/g, "");
      return { code: 0, stdout: (cmd[name] || "%" + name + "%") + "\r\n", stderr: "" };
    }
    if (command === node && real) {
      const r = spawnSync(process.execPath, args, { input: opts.input, cwd: opts.cwd, encoding: "utf8" });
      return { code: r.status, stdout: r.stdout, stderr: r.stderr };
    }
    if (command === node) return { code: 0, stdout: "ran", stderr: "" };
    throw new Error('exec: "' + command + '": executable file not found in %PATH%');
  };
  return { run, calls };
}

test("runner: sh where it exists, and then no other program is tried", async () => {
  const f = fake({ sh: () => ({ code: 0, stdout: "from sh", stderr: "" }) });
  const r = createRunner(f.run, "LAUNCHER", "p");
  assert.equal((await r.node("script", ["a"], { cwd: "/x" })).stdout, "from sh");
  assert.deepEqual(f.calls[0].slice(0, 2), ["sh", ["-c", "LAUNCHER", "p", "script", "a"]]);
  assert.equal(f.calls.length, 1);
});

test("runner: without sh it runs node -e, and remembers that sh is missing", async () => {
  const f = fake();
  const r = createRunner(f.run, "LAUNCHER", "p");
  assert.equal((await r.node("script", ["a", "b"], { cwd: "C:\\x", timeout: 5 }, "in")).stdout, "ran");
  assert.deepEqual(f.calls.map((c) => c[0]), ["sh", "node"]);
  assert.deepEqual(f.calls[1], ["node", ["-e", "script", "a", "b"], { cwd: "C:\\x", timeout: 5, input: "in" }]);
  await r.twin(["-c", "LIST", "p", "v"], "LISTNODE", ["v"], { cwd: "/x" });
  assert.deepEqual(f.calls.map((c) => c[0]), ["sh", "node", "node"], "sh is not tried again");
  assert.deepEqual(f.calls[2][1], ["-e", "LISTNODE", "v"]);
});

test("runner: node off the PATH is looked for where nvm-windows and the installer put it", async () => {
  const exe = "C:\\nvm4w\\nodejs\\node.exe";
  const f = fake({ node: exe, cmd: { NVM_SYMLINK: "C:\\nvm4w\\nodejs", ProgramFiles: "C:\\Program Files" } });
  const r = createRunner(f.run, "LAUNCHER", "p");
  assert.equal((await r.node("script", [], {})).stdout, "ran");
  assert.deepEqual(f.calls.filter((c) => c[0] === "cmd")[0][1], ["/d", "/c", "echo", "%NVM_SYMLINK%"]);
  assert.equal(f.calls.at(-1)[0], exe);
  const n = f.calls.length;
  await r.node("again", [], {});
  assert.deepEqual(f.calls.slice(n).map((c) => c[0]), [exe], "the node that worked is used directly");
  assert.ok(WINDOWS_NODE.every(([name, file]) => /^\w+$/.test(name) && file.endsWith("node.exe")));
});

test("runner: no node anywhere gives code 127 and a message; a timeout is thrown, not searched", async () => {
  const f = fake({ node: "never" });
  const r = createRunner(f.run, "LAUNCHER", "p");
  const out = await r.node("script", [], {});
  assert.equal(out.code, 127);
  assert.match(out.stderr, /node was not found/);
  const t = createRunner(async () => { throw new Error("sh ran longer than 1s"); }, "L", "p");
  await assert.rejects(t.node("s", [], {}), /ran longer/);
  const lost = createRunner(async () => { throw new Error("ssh: Connection timed out"); }, "L", "p");
  await assert.rejects(lost.node("s", [], {}), /Connection timed out/);
});

test("runner: sh that finds no node (127) falls back to node, and keeps its own answer if that fails too", async () => {
  const f = fake({ sh: () => ({ code: 127, stdout: "", stderr: "node not found" }), node: "never" });
  const out = await createRunner(f.run, "L", "p").node("s", [], {});
  assert.deepEqual([out.code, out.stderr], [127, "node not found"]);
  const g = fake({ sh: () => ({ code: 127, stdout: "", stderr: "x" }) });
  assert.equal((await createRunner(g.run, "L", "p").node("s", [], {})).stdout, "ran");
});

test("runner: a script too long for a Windows command line goes in on stdin, with the job's own stdin", async () => {
  const script = "let d = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', (c) => { d += c; });"
    + " process.stdin.on('end', () => process.stdout.write(JSON.stringify({ mode: process.argv[1], d, pad: PAD.length })));\n"
    + "const PAD = '" + "x".repeat(40000) + "';";
  const f = fake({ real: true });
  const r = createRunner(f.run, "L", "p");
  const out = await r.parts([], script, ["index"], { cwd: process.cwd() }, "stdin text");
  assert.equal(out.code, 0, out.stderr);
  assert.deepEqual(JSON.parse(out.stdout), { mode: "index", d: "stdin text", pad: 40000 });
  assert.ok(f.calls.at(-1)[1].join("").length < 2000, "the command line stays short");
});

test("runner: env falls back to a node that sets the variables", async () => {
  const f = fake({ real: true });
  const r = createRunner(f.run, "L", "p");
  const out = await r.env({ TABHAN_X: "1 2" }, "node", ["-e", "console.log(process.env.TABHAN_X)"], { cwd: process.cwd() });
  assert.equal(out.code, 0, out.stderr);
  // node (the fake's name for the real one) ran SPAWN, which started the program with the variable set.
  assert.ok(f.calls.some((c) => c[0] === "env") && f.calls.some((c) => c[1][0] === "-e"));
});

test("missingProgram: Go's and Windows' messages, not a lost connection", () => {
  for (const m of ['exec: "sh": executable file not found in %PATH%', 'exec: "sh": executable file not found in $PATH',
    "CreateProcess sh: The system cannot find the file specified.", "fork/exec /bin/sh: no such file or directory"]) assert.ok(missingProgram(new Error(m)), m);
  for (const m of ["ssh: connection timed out", "sh ran longer than 1m0s", "permission denied"]) assert.ok(!missingProgram(new Error(m)), m);
});

test("runner: the index command's resolver (over 100,000 characters) runs without sh, through stdin", async () => {
  const root = fixtureRepo({ name: "symfony" });
  const f = fake({ real: true });
  const out = await createRunner(f.run, LAUNCHER, "tabhan-symfony").parts(resolverArgs("index"), RESOLVER, ["index"], { cwd: root, timeout: 60000 }, JSON.stringify({ settings: {} }));
  assert.equal(out.code, 0, out.stderr);
  const launch = JSON.parse(out.stdout);
  assert.equal(launch.command, process.execPath);
  assert.equal(launch.args[3], "index");
  assert.equal(launch.args[4], root, "the folder is the working directory");
  assert.ok(f.calls.at(-1)[1].join("").length < 2000);
});
