// Oro frontend assets: public files of bundles ("bundles/<name>/..." is
// <Bundle>/Resources/public/..., as assets:install links them), @XBundle/...
// paths, and JS modules of jsmodules.yml (AssetBundle's webpack config resolves
// "<name>/js/foo" in public/bundles, then node_modules, after the aliases).
// Platform kind: "js.alias" (an aliases entry of a jsmodules.yml).
"use strict";
const fs = require("fs");
const path = require("path");
const yaml = require("./yaml");

const posix = (f) => f.split(path.sep).join("/");
const JSMODULES = /\/(Resources\/config(\/oro)?|layouts\/[^/]+\/config)\/jsmodules\.yml$/;
const ASSETS = /\/(Resources\/config\/oro|layouts\/[^/]+\/config)\/assets\.yml$/;
const isJsmodulesFile = (f) => JSMODULES.test(posix(f));
const isAssetsFile = (f) => ASSETS.test(posix(f));
const MODULE = /^(?:[\w-]+!)?@?[\w.-]+(?:\/[\w.@$-]+)+$/;
const JS_EXT = ["", ".js", ".ts", "/index.js"];

function isFile(p) { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }
const pick = (base, exts) => { for (const e of exts) if (isFile(base + e)) return base + e; return null; };

// Layout theme files of the bundles: Resources/views/layouts/<theme>/config/jsmodules.yml.
function extraFiles(index, discovered) {
  const out = [];
  for (const b of discovered.bundles || []) {
    const base = path.join(b.dir, "Resources/views/layouts");
    let themes;
    try { themes = fs.readdirSync(base, { withFileTypes: true }); } catch (e) { continue; }
    for (const t of themes) {
      const f = path.join(base, t.name, "config/jsmodules.yml");
      if (t.isDirectory() && fs.existsSync(f)) out.push(f);
    }
  }
  return out;
}

// The aliases of a jsmodules.yml: "name$" (exact) or "name" (a prefix) to a module.
function indexFile(index, file, text) {
  if (!isJsmodulesFile(file) || !/^aliases\s*:/m.test(text)) return [];
  const ls = yaml.lines(text);
  const ancs = yaml.allAncestors(ls);
  const out = [];
  ls.forEach((l, i) => {
    if (l.key === null || !l.value || ancs[i].length !== 1 || ancs[i][0] !== "aliases") return;
    const exact = l.key.endsWith("$");
    out.push({ kind: "js.alias", name: exact ? l.key.slice(0, -1) : l.key, exact, target: yaml.unquote(l.value),
      line: l.line, character: l.keyCol, length: l.keyLen });
  });
  return out;
}

// The module an alias turns name into, or null.
function alias(index, name) {
  for (const d of index.platformDefs("js.alias", name)) if (d.target !== name) return d.target;
  for (let i = name.lastIndexOf("/"); i > 0; i = name.lastIndexOf("/", i - 1)) {
    for (const d of index.platformDefs("js.alias", name.slice(0, i))) if (!d.exact) return d.target + name.slice(i);
  }
  return null;
}

// A bundle's public name: OroUIBundle is "oroui".
const shortName = (bundleName) => bundleName.toLowerCase().replace(/bundle$/, "");
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } }

// Bundles by their public name.
const names = new WeakMap();
function bundlesOf(index, short) {
  let m = names.get(index.bundles);
  if (!m) {
    m = new Map();
    for (const b of index.bundles) {
      const k = shortName(b.name);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(b);
    }
    names.set(index.bundles, m);
  }
  return m.get(short) || [];
}

// public/bundles/<short>/<rest>: the bundle's own file, else the installed one.
function publicFile(index, short, rest, exts) {
  for (const b of bundlesOf(index, short)) {
    const f = pick(path.join(b.dir, "Resources/public", rest), exts);
    if (f) return f;
  }
  return pick(path.join(index.root, "public/bundles", short, rest), exts);
}

// "bundles/<short>/..." (also with a leading slash) and "@XBundle/...": the file, or null.
function bundleFile(index, s) {
  if (/(^|\/)\.\.(\/|$)/.test(s)) return null; // stay inside the bundle
  let m = /^\/?bundles\/([^/*]+)\/([^*]+)$/.exec(s);
  if (m) {
    const exts = [""];
    if (/\.s?css$/.test(m[2])) return publicFile(index, m[1], m[2], exts) || publicFile(index, m[1], m[2].replace(/([^/]+)$/, "_$1"), exts);
    return publicFile(index, m[1], m[2], exts);
  }
  m = /^@(\w+Bundle)\/(.+)$/.exec(s);
  const dir = m && index.bundleDir(m[1]);
  return dir && isFile(path.join(dir, m[2])) ? path.join(dir, m[2]) : null;
}

// The file of a JS module name: loader prefixes go, aliases apply, then a
// bundle's public folder and node_modules.
function moduleFile(index, name, depth) {
  name = name.replace(/^[\w-]+!/, "").replace(/\$$/, "");
  if (!name || name.startsWith("/") || name.includes("..")) return null;
  const a = (depth || 0) < 5 ? alias(index, name) : null;
  const viaAlias = a && moduleFile(index, a, (depth || 0) + 1);
  if (viaAlias) return viaAlias;
  const i = name.indexOf("/");
  if (i > 0 && name[0] !== "@") {
    const f = publicFile(index, name.slice(0, i), name.slice(i + 1), JS_EXT);
    if (f) return f;
  }
  return i > 0 ? pick(path.join(index.root, "node_modules", name), JS_EXT) : null;
}

// What a string names: a public or bundle file, a module, or (in assets.yml) a ~package file.
function fileOf(index, s, file) {
  const f = bundleFile(index, s);
  if (f) return f;
  if (file && isAssetsFile(file) && /^~[^*]+$/.test(s)) return pick(path.join(index.root, "node_modules", s.slice(1)), ["", ".scss", ".css"]);
  return MODULE.test(s) ? moduleFile(index, s) : null;
}

// js.json for tabhan-typescript (platform.jsData; format in CLAUDE.md, "Files other plugins read"): the
// inputs of moduleFile above. bundles: short name -> bundle directory (first of the index order for a
// name two bundles share; moduleFile tries all in turn), publicDir: public/ (publicFile's fallback
// public/bundles/<short>/), aliases: every js.alias entry as {name, target, prefix, file, line}.
function jsData(index) {
  const bundles = {};
  for (const b of index.bundles) {
    const k = shortName(b.name);
    if (!Object.prototype.hasOwnProperty.call(bundles, k)) bundles[k] = b.dir;
  }
  const pub = path.join(index.root, "public");
  const aliases = [];
  for (const defs of (index._platform && index._platform.get("js.alias") || new Map()).values()) {
    for (const d of defs) {
      const rel = path.relative(index.root, d.file);
      aliases.push({ name: d.name, target: d.target, prefix: !d.exact, file: rel.startsWith("..") ? d.file : rel.split(path.sep).join("/"), line: d.line });
    }
  }
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  aliases.sort((a, b) => cmp(a.file, b.file) || a.line - b.line || cmp(a.name, b.name));
  return { bundles, publicDir: isDir(pub) ? pub : null, aliases };
}

module.exports = { jsData, shortName, extraFiles, indexFile, isJsmodulesFile, isAssetsFile, bundleFile, moduleFile, fileOf, alias };
