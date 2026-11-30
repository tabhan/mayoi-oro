// Finds bundles and the config files to index, statically: *Bundle.php
// under src/ and the vendor directory, config/bundles.php, and each bundle's
// Resources/config and config directories, plus the project's config/.
"use strict";
const fs = require("fs");
const path = require("path");
const { readText } = require("./files");

const SKIP = new Set([".git", ".svn", "node_modules", "Tests", "tests", "Test", "test", "Fixtures", "fixtures",
  "public", "translations", "views", "templates", "doc", "docs", "assets", "var", ".mayoi", "bin", "Migrations"]);
const CONFIG_EXT = /\.(ya?ml|xml|php)$/;

async function readdir(dir) {
  try { return await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return []; }
}

// Walks dir for *Bundle.php files: [{name, class?, dir, file}]. seen holds
// the real paths already walked, so symlink loops and links into vendor are walked once.
async function findBundles(dir, depth, out, seen, twigDirs) {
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
      if (twigDirs && /twig/i.test(e.name)) twigDirs.push(path.join(dir, e.name)); // Twig extensions, and maybe bundles
      subs.push(path.join(dir, e.name));
    }
  }
  await Promise.all(subs.map((s) => findBundles(s, depth - 1, out, seen, twigDirs)));
  return out;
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
    const t = readText(path.join(root, "config/bundles.php")) || "";
    return [...t.matchAll(/([\w\\]+)::class\s*=>/g)].map((m) => m[1].replace(/^\\/, ""));
  } catch (e) { return []; }
}

// {bundles, configDirs, files}
async function discover(root, autoload) {
  const bundles = [];
  const roots = [path.join(root, "src"), autoload.vendor];
  const walked = new Set(), twigDirs = [];
  // The folders are walked side by side and answer in any order: each root's bundles are put
  // in the order of their paths, so that the index (and which of two definitions comes last)
  // is the same at every start.
  const byPath = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  for (const r of roots) {
    const found = await findBundles(r, 9, [], walked, twigDirs);
    bundles.push(...found.sort((a, b) => byPath(a.file, b.file)));
  }
  twigDirs.sort();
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
  // Each folder's files, in the order of the folders: the project's config first, then the bundles'.
  const parts = await Promise.all(configDirs.map(async (d) => { const f = [], dirs = []; await configFiles(d, f, 6, dirs); return { f: f.sort(), dirs }; }));
  const files = [].concat(...parts.map((p) => p.f)), allDirs = [].concat(...parts.map((p) => p.dirs));
  // Templates: the project's templates/ (and Symfony 3's app/Resources/views) and each bundle's views.
  const viewDirs = [path.join(root, "templates"), path.join(root, "app/Resources/views")];
  for (const b of bundles) {
    viewDirs.push(path.join(b.dir, "Resources/views"), path.join(b.dir, "templates"));
    if (path.basename(b.dir) === "src") viewDirs.push(path.join(path.dirname(b.dir), "templates"));
  }
  return { bundles, configDirs: [...new Set(allDirs)], files: [...new Set(files)], twigDirs,
    viewDirs: [...new Set(viewDirs)].filter((d) => fs.existsSync(d)) };
}

module.exports = { discover, findBundles, bundlesPhp, configFiles };
