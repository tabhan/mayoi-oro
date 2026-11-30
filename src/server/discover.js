// Finds bundles and the config files to index, statically: *Bundle.php
// under src/ and the vendor directory, config/bundles.php, and each bundle's
// Resources/config and config directories, plus the project's config/.
"use strict";
const fs = require("fs");
const path = require("path");

const SKIP = new Set([".git", ".svn", "node_modules", "Tests", "tests", "Test", "test", "Fixtures", "fixtures",
  "public", "translations", "views", "templates", "doc", "docs", "assets", "var", ".mayoi", "bin", "Migrations"]);
const CONFIG_EXT = /\.(ya?ml|xml|php)$/;

async function readdir(dir) {
  try { return await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return []; }
}

// Walks dir for *Bundle.php files: [{name, class?, dir, file}]. seen holds
// the real paths already walked, so symlink loops and links into vendor are walked once.
async function findBundles(dir, depth, out, seen) {
  if (depth < 0) return out;
  seen = seen || new Set();
  let real;
  try { real = await fs.promises.realpath(dir); } catch (e) { return out; }
  if (seen.has(real)) return out;
  seen.add(real);
  const ents = await readdir(dir);
  const subs = [];
  for (const e of ents) {
    if (e.isFile() && /^\w+Bundle\.php$/.test(e.name)) {
      out.push({ name: e.name.slice(0, -4), dir, file: path.join(dir, e.name) });
    } else if ((e.isDirectory() || e.isSymbolicLink()) && !SKIP.has(e.name) && !e.name.startsWith(".")) {
      if (e.name === "Resources" || e.name === "config") continue;
      subs.push(path.join(dir, e.name));
    }
  }
  await Promise.all(subs.map((s) => findBundles(s, depth - 1, out, seen)));
  return out;
}

// Folders called name under dir.
async function findNamed(dir, name, depth, out, seen) {
  if (depth < 0) return;
  let real;
  try { real = await fs.promises.realpath(dir); } catch (e) { return; }
  if (seen.has(real)) return;
  seen.add(real);
  for (const e of await readdir(dir)) {
    if (!e.isDirectory() || SKIP.has(e.name) || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.name === name) out.push(p); else await findNamed(p, name, depth - 1, out, seen);
  }
}

// Config files under dir, recursively; every directory walked goes into dirs.
async function configFiles(dir, out, depth, dirs) {
  if (depth < 0) return out;
  if (dirs) dirs.push(dir);
  for (const e of await readdir(dir)) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await configFiles(p, out, depth - 1, dirs);
    else if (CONFIG_EXT.test(e.name)) out.push(p);
  }
  return out;
}

// Bundles named in config/bundles.php (class names).
function bundlesPhp(root) {
  try {
    const t = fs.readFileSync(path.join(root, "config/bundles.php"), "utf8");
    return [...t.matchAll(/([\w\\]+)::class\s*=>/g)].map((m) => m[1].replace(/^\\/, ""));
  } catch (e) { return []; }
}

// {bundles, configDirs, files}
async function discover(root, autoload) {
  const bundles = [];
  const roots = [path.join(root, "src"), autoload.vendor];
  const walked = new Set();
  for (const r of roots) await findBundles(r, 9, bundles, walked);
  const seen = new Set(bundles.map((b) => b.file));
  for (const cls of bundlesPhp(root)) {
    const f = autoload.file(cls);
    if (f && !seen.has(f)) { seen.add(f); bundles.push({ name: path.basename(f, ".php"), dir: path.dirname(f), file: f }); }
  }
  const dirs = [path.join(root, "config"), path.join(root, "app/config")];
  for (const b of bundles) {
    dirs.push(path.join(b.dir, "Resources/config"));
    // AbstractBundle layout: config/ next to src/.
    dirs.push(path.join(b.dir, "config"));
    if (path.basename(b.dir) === "src") dirs.push(path.join(path.dirname(b.dir), "config"));
  }
  // The same directory reached through a link is read once.
  const real = new Map();
  for (const d of dirs) {
    try { const r = fs.realpathSync(d); if (!real.has(r)) real.set(r, d); } catch (e) { /* missing */ }
  }
  const configDirs = [...real.values()];
  const files = [], allDirs = [];
  await Promise.all(configDirs.map((d) => configFiles(d, files, 6, allDirs)));
  const controllerDirs = bundles.map((b) => path.join(b.dir, "Controller"));
  await findNamed(path.join(root, "src"), "Controller", 8, controllerDirs, new Set());
  return { bundles, configDirs: [...new Set(allDirs)], files: [...new Set(files)], controllerDirs: [...new Set(controllerDirs)] };
}

module.exports = { discover, findBundles, bundlesPhp, configFiles };
