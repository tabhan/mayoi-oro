// Class name to file through Composer's generated autoload maps (static).
"use strict";
const fs = require("fs");
const path = require("path");
const php = require("./php");
const { readText } = require("./files");

// Composer's maps are generated and may be large; a class file is read with the cap of every source file.
function read(file) { try { return fs.readFileSync(file, "utf8"); } catch (e) { return null; } }

function vendorDir(root) {
  if (process.env.COMPOSER_VENDOR_DIR) return path.resolve(root, process.env.COMPOSER_VENDOR_DIR);
  try {
    const dir = (JSON.parse(read(path.join(root, "composer.json"))).config || {})["vendor-dir"];
    if (typeof dir === "string" && dir) return path.resolve(root, dir);
  } catch (e) { /* none */ }
  return path.join(root, "vendor");
}

// Parses autoload_psr4.php / autoload_classmap.php style arrays.
function parseMap(text, vendor, base) {
  const out = new Map();
  if (!text) return out;
  const unq = (s) => s.replace(/\\\\/g, "\\").replace(/\\'/g, "'");
  const pathExpr = (e) => {
    const m = /^\$(vendorDir|baseDir)\s*\.\s*'((?:[^'\\]|\\.)*)'$/.exec(e.trim());
    if (m) return (m[1] === "vendorDir" ? vendor : base) + unq(m[2]);
    const q = /^'((?:[^'\\]|\\.)*)'$/.exec(e.trim());
    return q ? unq(q[1]) : null;
  };
  const re = /'((?:[^'\\]|\\.)*)'\s*=>\s*(array\(([^)]*)\)|\$\w+\s*\.\s*'(?:[^'\\]|\\.)*')/g;
  let m;
  while ((m = re.exec(text))) {
    const parts = m[3] !== undefined ? m[3].split(/,(?=\s*\$|\s*')/) : [m[2]];
    const dirs = parts.map(pathExpr).filter(Boolean);
    if (dirs.length) out.set(unq(m[1]), dirs);
  }
  return out;
}

function stamp(f) { try { return String(fs.statSync(f).mtimeMs); } catch (e) { return "-"; } }

class Autoload {
  constructor(root) {
    this.root = root;
    this.vendor = vendorDir(root);
    const cdir = path.join(this.vendor, "composer");
    this.psr4File = path.join(cdir, "autoload_psr4.php");
    this.stamp = stamp(this.psr4File) + ":" + stamp(this.classmapFile = path.join(cdir, "autoload_classmap.php"));
    this.psr4 = parseMap(read(this.psr4File), this.vendor, root);
    this.classmap = null;
    // composer.json of the project when composer has not generated maps.
    try {
      const a = (JSON.parse(read(path.join(root, "composer.json"))) || {});
      for (const sect of [a.autoload, a["autoload-dev"]]) {
        for (const [p, d] of Object.entries((sect || {})["psr-4"] || {})) {
          if (!this.psr4.has(p)) this.psr4.set(p, [].concat(d).map((x) => path.resolve(root, x)));
        }
      }
    } catch (e) { /* none */ }
    this.prefixes = [...this.psr4.keys()].sort((a, b) => b.length - a.length);
    this.cache = new Map();
  }

  // Whether composer regenerated its maps since (then make a new Autoload).
  stale() { return stamp(this.psr4File) + ":" + stamp(this.classmapFile) !== this.stamp; }

  // Absolute file of a class, or null.
  file(cls) {
    cls = php.normalize(cls);
    if (this.cache.has(cls)) return this.cache.get(cls);
    let found = null;
    for (const p of this.prefixes) {
      if (p && !cls.startsWith(p)) continue;
      const rel = cls.slice(p.length).split("\\").join("/") + ".php";
      for (const d of this.psr4.get(p)) {
        const f = path.join(d, rel);
        if (fs.existsSync(f)) { found = f; break; }
      }
      if (found) break;
    }
    if (!found) {
      if (!this.classmap) this.classmap = parseMap(read(this.classmapFile), this.vendor, this.root);
      const c = this.classmap.get(cls);
      if (c && fs.existsSync(c[0])) found = c[0];
    }
    if (found) this.cache.set(cls, found); // a class may appear later: do not remember misses
    return found;
  }

  // {file, line, character, length} of the class declaration, or null.
  locate(cls) {
    const f = this.file(cls);
    if (!f) return null;
    const short = php.normalize(cls).split("\\").pop();
    const p = php.findDeclaration(readText(f) || "", short) || { line: 0, character: 0, length: 0 };
    return Object.assign({ file: f }, p);
  }

  // The method's declaration in the class or its parents.
  locateMethod(cls, method, depth) {
    depth = depth || 0;
    for (let i = 0; cls && i < 8 && depth < 4; i++) {
      const f = this.file(cls);
      if (!f) return null;
      const text = readText(f) || "";
      const p = php.findMethod(text, method);
      if (p) return Object.assign({ file: f }, p);
      for (const tr of php.traitsOf(text)) {
        const l = this.locateMethod(tr, method, depth + 1);
        if (l) return l;
      }
      cls = php.parentOf(text, php.normalize(cls).split("\\").pop());
    }
    return null;
  }
}

module.exports = { Autoload, parseMap, vendorDir };
