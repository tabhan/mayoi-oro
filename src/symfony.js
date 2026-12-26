// Mayoi language-server resolver of the plugin (PLUGIN_NAME), run as
// `node -e <this> <yaml|xml|twig|php|html|index|detect>` by src/launch.sh on the folder's machine.
// scripts/build.mjs prepends tabhan-php's src/resolve.js as UPSTREAM and sets
// SERVER to the bundled src/server (brotli, base64). Reads {root, settings} on
// stdin and prints one JSON launch description. Must not contain a dollar sign
// followed by a brace: Mayoi would substitute it as a setting reference.
const fs = require("fs");
const os = require("os");
const path = require("path");
const cp = require("child_process");
const zlib = require("zlib");

function git(root, args) {
  try {
    return cp.execFileSync("git", ["-C", root].concat(args), { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 8000 });
  } catch (e) {
    return null;
  }
}

function addCacheExclude(root, storage) {
  const top = git(root, ["rev-parse", "--show-toplevel"]);
  const out = git(root, ["rev-parse", "--git-path", "info/exclude"]);
  if (top === null || out === null) return;
  const rel = path.relative(fs.realpathSync(top.trim()), fs.realpathSync(storage));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return;
  const file = path.resolve(root, out.trim());
  const line = "/" + rel.split(path.sep).join("/") + "/";
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch (e) { /* not there yet */ }
  if (text.split(/\r?\n/).includes(line)) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, (text && !text.endsWith("\n") ? "\n" : "") + line + "\n");
  } catch (e) { /* read-only repository */ }
}

// Writes the server script once per version into the storage folder.
function serverFile(storage) {
  const file = path.join(storage, "server-" + SERVER_HASH + ".js");
  if (fs.existsSync(file)) return file;
  const tmp = file + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, zlib.brotliDecompressSync(Buffer.from(SERVER, "base64")));
  fs.renameSync(tmp, file);
  for (const f of fs.readdirSync(storage)) {
    if (/^server-\w+\.js$/.test(f) && path.join(storage, f) !== file) try { fs.unlinkSync(path.join(storage, f)); } catch (e) { /* in use */ }
  }
  return file;
}

// Whether the folder is a Symfony project (one built on Symfony included): a composer.json at its root that
// requires the framework or a bundle, or is a bundle, or a kernel's bundle list beside it. Only there the
// servers index and write; the plugin's commands ask through the mode "detect".
function symfonyProject(root) {
  let c;
  try { c = JSON.parse(fs.readFileSync(path.join(root, "composer.json"), "utf8")) || {}; } catch (e) { return false; }
  const needs = Object.keys(Object.assign({}, c.require, c["require-dev"]));
  const framework = /^(symfony\/(symfony|framework-bundle|http-kernel|dependency-injection|routing)$|oro\/|[^/]+\/.+-bundle$)/;
  return c.type === "symfony-bundle" || /^(symfony\/symfony$|oro\/)/.test(c.name || "") || needs.some((n) => framework.test(n))
    || ["config/bundles.php", "app/AppKernel.php"].some((f) => fs.existsSync(path.join(root, f)));
}

// A language server that knows nothing, for the other folders: Mayoi starts a server for every file of its
// language, and reports one that does not start.
function idle() {
  let buffer = Buffer.alloc(0);
  process.stdin.on("data", (data) => {
    buffer = Buffer.concat([buffer, data]);
    for (;;) {
      const head = buffer.indexOf("\r\n\r\n");
      if (head < 0) return;
      const end = head + 4 + Number(/Content-Length: *([0-9]+)/i.exec(buffer.subarray(0, head).toString())[1]);
      if (buffer.length < end) return;
      const message = JSON.parse(buffer.subarray(head + 4, end).toString());
      buffer = buffer.subarray(end);
      if (message.method === "exit") process.exit(0);
      if (message.id === undefined || !message.method) continue;
      const body = JSON.stringify({ jsonrpc: "2.0", id: message.id, result: message.method === "initialize" ? { capabilities: {} } : null });
      process.stdout.write("Content-Length: " + Buffer.byteLength(body) + "\r\n\r\n" + body);
    }
  });
}

// Outside a Symfony project: PHP files keep Intelephense alone, with its own cache outside the folder
// (the storage folder given to UPSTREAM exists already, and is taken out again); the other servers idle.
function resolveOther(root, settings, env, mode) {
  if (mode === "index") return { command: process.execPath, args: ["-e", ""] };
  if (mode !== "php") return { command: process.execPath, args: ["-e", "(" + idle + ")()"] };
  const up = UPSTREAM.resolve({ root, settings: Object.assign({}, settings, { storagePath: os.tmpdir(), autoExcludeCache: false }) }, env);
  if (up.initializationOptions) delete up.initializationOptions.storagePath;
  return up;
}

function resolveSymfony(input, env, mode) {
  const root = input.root || process.cwd(); // index: the plugin runs it in the folder
  const settings = Object.assign({}, input.settings || {});
  const opt = (k, d) => (settings[k] === undefined || settings[k] === null || settings[k] === "" ? d : settings[k]);
  if (mode === "detect") return { project: symfonyProject(root) };
  if (!symfonyProject(root)) return resolveOther(root, settings, env, mode);
  settings.storagePath = opt("storagePath", ".mayoi/" + PLUGIN_NAME);
  const storage = path.resolve(root, settings.storagePath);
  fs.mkdirSync(storage, { recursive: true });
  const file = serverFile(storage);
  // A small young generation: the index is read once and kept, and with the default the
  // heap grows to three times what it holds (about 100 MB less memory per server). The
  // server collects once what reading the files left behind (gc).
  const args = ["--max-semi-space-size=4", "--expose-gc", file, mode, root];
  if (mode !== "php") {
    if (opt("autoExcludeCache", true)) addCacheExclude(root, storage);
    const launch = { command: process.execPath, args, env: { TABHAN_PLUGIN: PLUGIN_NAME } };
    return launch;
  }
  const up = UPSTREAM.resolve({ root, settings }, env);
  // Intelephense missing: hand Mayoi its name so that it shows the install hint.
  if (!path.isAbsolute(up.command)) return up;
  const launchEnv = Object.assign({}, up.env || {});
  launchEnv.TABHAN_PLUGIN = PLUGIN_NAME;
  launchEnv.TABHAN_SYMFONY_UPSTREAM = JSON.stringify({ command: up.command, args: up.args, env: up.env || {} });
  return { command: process.execPath, args, env: launchEnv,
    initializationOptions: up.initializationOptions, configuration: up.configuration };
}

let data = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { data += c; });
process.stdin.on("end", () => {
  const mode = process.argv[1] || "php";
  process.stdout.write(JSON.stringify(resolveSymfony(JSON.parse(data || "{}"), process.env, mode)));
});
