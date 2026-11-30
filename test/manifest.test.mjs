import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build, launchModule } from "../scripts/build.mjs";
import { repo } from "./helpers.mjs";

const manifest = JSON.parse(readFileSync(join(repo, "plugin.json"), "utf8"));

test("plugin.json embeds the current src/resolve.js (run node scripts/build.mjs)", () => {
  assert.equal(readFileSync(join(repo, "plugin.json"), "utf8"), build());
});

test("plugin/launch.mjs holds the current launcher and resolver (run node scripts/build.mjs)", () => {
  assert.equal(readFileSync(join(repo, "plugin/launch.mjs"), "utf8"), launchModule());
});

test("manifest declares the php, yaml and xml servers with resolve", () => {
  assert.equal(manifest.name, "tabhan-symfony");
  const servers = manifest.contributes.languageServers;
  assert.deepEqual(servers.map((s) => [s.id, s.languages]),
    [["tabhan-symfony.php", ["php"]], ["tabhan-symfony.yaml", ["yaml"]], ["tabhan-symfony.xml", ["xml"]], ["tabhan-symfony.twig", ["twig"]],
      ["tabhan-symfony.javascript", ["javascript"]]]);
  assert.equal(servers[0].install, "npm install -g intelephense");
  assert.equal(servers[4].install, "npm install -g typescript-language-server typescript@5");
  for (const s of servers) {
    assert.ok(s.id.startsWith("tabhan-symfony."));
    assert.equal(s.command, undefined, "command and resolve are exclusive");
    assert.equal(s.resolve.command, "sh");
    assert.equal(s.resolve.args[4], s.id.split(".").pop(), "mode argument");
    for (const a of s.resolve.args) assert.ok(!a.includes("${"), "Mayoi would substitute ${...}");
    // Linux allows one argument 128 KiB (MAX_ARG_STRLEN), whatever the size of the command line: the
    // resolver is cut into parts that a short script joins, so that it may grow with the server.
    for (const a of s.resolve.args) assert.ok(Buffer.byteLength(a) < 32 * 1024, "an argument of " + Buffer.byteLength(a) + " bytes");
    assert.ok(Buffer.byteLength(s.resolve.args.join(" ")) < 900 * 1024, "the command line stays under macOS's 1 MiB for arguments and environment");
  }
});

test("settings have valid types and defaults", () => {
  const types = { string: "string", number: "number", boolean: "boolean", array: "object" };
  for (const [k, v] of Object.entries(manifest.contributes.settings)) {
    assert.ok(types[v.type], k + " type");
    assert.equal(typeof v.default, types[v.type], k + " default");
    assert.ok(v.description, k + " description");
  }
});

test("icon theme files exist and only define PHP icons", () => {
  const [t] = manifest.contributes.iconThemes;
  const theme = JSON.parse(readFileSync(join(repo, t.path), "utf8"));
  assert.equal(theme.file, undefined, "no default file icon: other files keep Mayoi's");
  assert.equal(theme.folder, undefined);
  for (const def of Object.values(theme.iconDefinitions)) {
    const svg = readFileSync(join(repo, "icons", def.iconPath), "utf8");
    assert.match(svg, /^<svg [^>]*viewBox="0 0 24 24"/);
  }
  assert.equal(theme.fileExtensions.php, "php");
});

test("commands and shortcuts use the plugin's prefix; main exists", () => {
  for (const c of manifest.contributes.commands) assert.ok(c.id.startsWith(manifest.name + "."), c.id);
  const ids = new Set(manifest.contributes.commands.map((c) => c.id));
  for (const k of manifest.contributes.keybindings) assert.ok(ids.has(k.command), k.command);
  assert.deepEqual(manifest.contributes.keybindings.map((k) => k.mac), ["cmd+alt+p", "cmd+alt+r", "cmd+alt+o", "cmd+alt+t", "cmd+shift+;", "cmd+alt+/"]);
  assert.match(readFileSync(join(repo, "plugin/id.mjs"), "utf8"), new RegExp(`PREFIX = "${manifest.name}"`));
});

test("main.ts exports what plugins built on this one call", () => {
  const src = readFileSync(join(repo, "plugin/main.ts"), "utf8");
  for (const name of ["openFile", "refreshFiles", "requirePrograms", "checkPrograms"]) assert.match(src, new RegExp("export (async )?function " + name + "\\("));
  for (const name of ["openFileCommand", "refreshFilesCommand"]) assert.match(src, new RegExp("export const " + name + " = "));
});

test("symfony.ts exports the commands plugins built on this one may replace", () => {
  const src = readFileSync(join(repo, "plugin/symfony.ts"), "utf8");
  for (const name of ["goToRouteCommand", "goToClassCommand", "goToTemplateCommand", "goToBundleCommand", "rebuildIndexCommand"]) {
    assert.match(src, new RegExp("export const " + name + " = commands\\.register\\("));
  }
  const ids = manifest.contributes.commands.map((c) => c.id);
  for (const id of ["goToTemplate", "goToBundle"]) assert.ok(ids.includes(manifest.name + "." + id), id);
});

test("symfony.ts adds typescript-language-server to the programs the plugin looks for", () => {
  const src = readFileSync(join(repo, "plugin/symfony.ts"), "utf8");
  assert.match(src, /requirePrograms\(\[\{ name: "typescript-language-server", [^\]]*setting: "javascriptPath",\s*packages: \["typescript-language-server", "typescript@5"\]/);
});
