// Builds plugin.json's language-server resolvers. Each runs
//   sh -c <src/launch.sh> tabhan-symfony <resolver> <mode>
// where launch.sh finds node and runs node -e <resolver> <mode>; the mode is
// the last word of the server's id (php, yaml, xml, twig, javascript). The
// resolver is tabhan-php's src/resolve.js (as UPSTREAM), the bundled src/server/*.js
// (brotli + base64, as SERVER) and src/symfony.js.
// Run: node scripts/build.mjs   (tests fail when plugin.json is out of date)
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { brotliCompressSync, constants } from "node:zlib";

const root = new URL("..", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

// One CommonJS file from src/server/*.js with a tiny module loader.
export function bundle() {
  const names = readdirSync(new URL("src/server", root)).filter((f) => f.endsWith(".js")).sort();
  const mods = names.map((f) => JSON.stringify(f.slice(0, -3)) + ": function (module, exports, require) {\n"
    + read("src/server/" + f) + "\n}").join(",\n");
  return "\"use strict\";\nconst __mods = {\n" + mods + "\n};\nconst __cache = {};\n"
    + "function __req(n) {\n  const k = n.replace(/^\\.\\//, \"\").replace(/\\.js$/, \"\");\n"
    + "  if (!n.startsWith(\".\")) return require(n);\n  if (__cache[k]) return __cache[k].exports;\n"
    + "  const m = (__cache[k] = { exports: {} });\n  __mods[k](m, m.exports, __req);\n  return m.exports;\n}\n__req(\"./main\");\n";
}

export function resolver(name = "tabhan-symfony") {
  const server = bundle();
  const packed = brotliCompressSync(Buffer.from(server), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).toString("base64");
  const hash = createHash("sha256").update(server).digest("hex").slice(0, 12);
  // tabhan-php's resolver as a module: it exports when __filename is not "[eval]".
  const upstream = "const UPSTREAM = (function () {\nconst module = { exports: {} };\nconst __filename = \"upstream\";\n"
    + read("src/resolve.js") + "\nreturn module.exports;\n})();\n";
  return upstream + "const PLUGIN_NAME = " + JSON.stringify(name) + ";\nconst SERVER_HASH = \"" + hash + "\";\nconst SERVER = \""
    + packed + "\";\n" + read("src/symfony.js");
}

export function build() {
  const manifest = JSON.parse(read("plugin.json"));
  const launcher = read("src/launch.sh");
  const script = resolver(manifest.name);
  for (const [name, text] of [["resolver", script], ["launch.sh", launcher]]) {
    if (text.includes("${")) throw new Error(name + " must not contain a dollar-brace sequence");
  }
  for (const s of manifest.contributes.languageServers) {
    const mode = s.id.split(".").pop();
    s.resolve = { command: "sh", args: ["-c", launcher, manifest.name, script, mode] };
  }
  return JSON.stringify(manifest, null, 2) + "\n";
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  writeFileSync(new URL("plugin.json", root), build());
}
