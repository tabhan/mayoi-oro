// Mayoi language-server resolver for Intelephense.
// Embedded into plugin.json by scripts/build.mjs; src/launch.sh finds node and runs it as `node -e <this>` on
// an SSH host or a folder with a POSIX shell. A local folder runs this file itself (manifest localResolve:
// `node src/resolve.js`), which is what Windows needs: it has no sh. Reads {root, settings} on stdin
// and prints one JSON launch description. Must not contain a dollar sign
// followed by a brace: Mayoi would substitute it as a setting reference.
const fs = require("fs");
const path = require("path");
const cp = require("child_process");

// Intelephense's own default files.exclude; ours replaces it, so keep these.
const DEFAULT_EXCLUDES = [
  "**/.git/**", "**/.svn/**", "**/.hg/**", "**/CVS/**", "**/.DS_Store/**",
  "**/node_modules/**", "**/bower_components/**", "**/vendor/**/{Tests,tests}/**",
  "**/.history/**", "**/vendor/**/vendor/**",
];
const NO_GIT_EXCLUDES = ["var/cache/", "var/logs/", "public/bundles/", "public/media/"];
const MAX_GIT_EXCLUDES = 2000;

function git(root, args) {
  try {
    return cp.execFileSync("git", ["-C", root].concat(args), {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 8000, maxBuffer: 64 << 20,
    });
  } catch (e) {
    return null;
  }
}

function trimSlashes(p) {
  return p.replace(/^\.\//, "").replace(/\/+$/, "");
}

function vendorDir(root, env) {
  if (env.COMPOSER_VENDOR_DIR) return trimSlashes(env.COMPOSER_VENDOR_DIR);
  try {
    const file = path.resolve(root, env.COMPOSER || "composer.json");
    const dir = (JSON.parse(fs.readFileSync(file, "utf8")).config || {})["vendor-dir"];
    if (typeof dir === "string" && dir) return trimSlashes(dir);
  } catch (e) { /* no or unreadable composer.json */ }
  return "vendor";
}

// The folder of the project below root: root itself, else the first subfolder, two deep at most, that test takes
// ("" for root, null for none). Installed packages and build output are not looked into.
function findApp(root, test) {
  let level = [""];
  for (let depth = 0; depth <= 2; depth++) {
    const found = level.find((dir) => test(path.join(root, dir)));
    if (found !== undefined) return found;
    const next = [];
    for (const dir of depth < 2 ? level : []) {
      let entries = [];
      try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch (e) { /* unreadable */ }
      for (const e of entries) {
        if (e.isDirectory() && !e.name.startsWith(".") && !["node_modules", "vendor", "var", "public"].includes(e.name)) {
          next.push(dir ? dir + "/" + e.name : e.name);
        }
      }
    }
    level = next.sort();
  }
  return null;
}

function isAncestorOrSame(dir, sub) {
  return sub === dir || sub.startsWith(dir + "/");
}

// Paths relative to root that git ignores (directories end in "/"), minus the
// vendor directory, anything inside it, and any directory that contains it.
function gitIgnored(root, vendor) {
  const out = git(root, ["ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z"]);
  if (out === null) return null;
  const vendorRel = (path.isAbsolute(vendor) ? path.relative(root, vendor) : vendor).split(path.sep).join("/");
  return out.split("\0").filter(Boolean).filter((p) => {
    const dir = p.endsWith("/");
    if (!dir && !p.endsWith(".php")) return false;
    const bare = trimSlashes(p);
    return !isAncestorOrSame(vendorRel, bare) && !isAncestorOrSame(bare, vendorRel);
  });
}

function toGlob(root, rel) {
  const abs = path.join(root, rel).split(path.sep).join("/").replace(/[\\[\]{}()*?!]/g, "\\$&");
  return rel.endsWith("/") ? abs.replace(/\/?$/, "/**") : abs;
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
  } catch (e) { /* read-only repository: leave it */ }
}

// On Windows an npm program is a name.cmd file: try the PATHEXT extensions too.
function findProgram(name, dirs, env) {
  if (name.includes("/") || name.includes("\\")) return name;
  const exts = process.platform === "win32" ? [""].concat(((env && env.PATHEXT) || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)) : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const p = path.join(dir, name + ext);
      try { if (fs.statSync(p).isFile()) { fs.accessSync(p, fs.constants.X_OK); return p; } } catch (e) { /* next */ }
    }
  }
  return null;
}

// The setting "active" for the folder: "automatic", "on" or "off"; the folder's .mayoi/settings.json goes first
// (Mayoi takes no plugin setting from it, and reads no settings of an SSH folder).
function folderMode(root, settings, name) {
  let value = settings.active;
  try {
    const set = JSON.parse(fs.readFileSync(path.join(root, ".mayoi", "settings.json"), "utf8")).plugins[name].active;
    if (set) value = set;
  } catch (e) { /* the folder chooses nothing */ }
  return value === "on" || value === "off" ? value : "automatic";
}

// A language server that knows nothing, where the plugin is off: Mayoi starts a server for every file of its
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

function idleLaunch() {
  return { command: process.execPath, args: ["-e", "(" + idle + ")()"] };
}

function launch(input, env) {
  return folderMode(input.root, input.settings || {}, "tabhan-php") === "off" ? idleLaunch() : resolve(input, env);
}

function resolve(input, env) {
  const root = input.root;
  const s = input.settings || {};
  const opt = (k, d) => (s[k] === undefined || s[k] === null || s[k] === "" ? d : s[k]);

  // The editor's PATH may lack node's folder (nvm): look there too, return an
  // absolute program, and put node's folder on the server's PATH for its
  // `#!/usr/bin/env node` line.
  const nodeDir = path.dirname(process.execPath);
  const searchPath = [nodeDir].concat((env.PATH || "").split(path.delimiter)).filter(Boolean);
  const name = opt("path", "intelephense");
  const program = findProgram(name, searchPath, env) || name;
  const args = opt("args", ["--stdio"]);
  const maxMemory = Number(opt("maxMemory", 0));
  const launchEnv = { PATH: searchPath.join(path.delimiter) };
  if (maxMemory > 0) {
    launchEnv.NODE_OPTIONS = ((env.NODE_OPTIONS || "") + " --max-old-space-size=" + Math.floor(maxMemory)).trim();
  }

  const storage = path.resolve(root, opt("storagePath", ".mayoi/tabhan-php"));
  try { fs.mkdirSync(storage, { recursive: true }); } catch (e) { /* server reports it */ }
  if (opt("autoExcludeCache", true)) addCacheExclude(root, storage);

  let exclude = DEFAULT_EXCLUDES.slice();
  if (opt("useGitignore", true)) {
    const app = findApp(root, (dir) => fs.existsSync(path.join(dir, "composer.json"))) || "";
    const vendor = path.join(app, vendorDir(path.join(root, app), env));
    const ignored = gitIgnored(root, vendor);
    const rels = ignored === null ? NO_GIT_EXCLUDES : ignored.slice(0, MAX_GIT_EXCLUDES);
    exclude = exclude.concat(rels.map((r) => toGlob(root, r)));
  }
  exclude = exclude.concat(opt("excludes", []));

  const initializationOptions = { storagePath: storage };
  const licenceKey = opt("licenceKey", "");
  if (licenceKey) initializationOptions.licenceKey = licenceKey;

  const intelephense = {
    files: { maxSize: Math.round(Number(opt("maxFileSize", 5)) * 1000000), exclude },
  };
  const phpVersion = opt("phpVersion", "");
  if (phpVersion) intelephense.environment = { phpVersion };

  const result = { command: program, args, initializationOptions, configuration: { intelephense } };
  result.env = launchEnv;
  return result;
}

if (require.main !== module && __filename !== "[eval]") {
  module.exports = { resolve, findApp, folderMode, idleLaunch, vendorDir, gitIgnored };
} else {
  let data = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (c) => { data += c; });
  process.stdin.on("end", () => {
    process.stdout.write(JSON.stringify(launch(JSON.parse(data || "{}"), process.env)));
  });
}
