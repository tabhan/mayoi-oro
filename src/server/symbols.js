// oro.json and translations.json in the storage folder (next to routes.json), for the Go to Oro
// Definition command. oro.json:
// the datagrids, operations, action groups, ACL resources, workflows and menus the index knows,
// and the JS modules (every bundle's Resources/public/js file by its module name, and the
// aliases of jsmodules.yml),
// as [{type, name, file (relative to the project), line}].
"use strict";
const fs = require("fs");
const path = require("path");
const assets = require("./assets");
const crypto = require("crypto");
const translations = require("./translations");

// Platform kind -> the type shown in the picker. Kinds no module provides are left out.
const KINDS = [["datagrid", "datagrid"], ["operation", "operation"], ["action_group", "action group"], ["acl", "ACL"],
  ["workflow", "workflow"], ["nav.menu", "menu"]];

function list(index) {
  const out = [], seen = new Set();
  for (const [kind, type] of KINDS) {
    const names = index._platform && index._platform.get(kind);
    if (!names) continue;
    for (const [name, defs] of names) {
      for (const d of defs) {
        const file = path.relative(index.root, d.file);
        const k = type + "\0" + name + "\0" + file + "\0" + d.line;
        if (!seen.has(k)) { seen.add(k); out.push({ type, name, file, line: d.line }); }
      }
    }
  }
  jsModules(index, out);
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return out.sort((a, b) => cmp(a.name, b.name) || cmp(a.type, b.type) || cmp(a.file, b.file) || a.line - b.line);
}

// JS modules: "orodatagrid/js/datagrid/cell/select-row-cell" for each bundle's
// Resources/public/js/**.js, and each jsmodules.yml alias ("oro/datagrid/cell/select-row-cell")
// with the file it names.
function jsModules(index, out) {
  const seen = new Set();
  const add = (name, file) => {
    const k = name + "\0" + file;
    if (!seen.has(k)) { seen.add(k); out.push({ type: "JS module", name, file: path.relative(index.root, file), line: 0 }); }
  };
  const walk = (dir, rel, depth) => {
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth > 0 && e.name !== "node_modules") walk(p, rel + "/" + e.name, depth - 1); }
      else if (/\.js$/.test(e.name) && !/\.min\.js$/.test(e.name)) add(rel + "/" + e.name.slice(0, -3), p);
    }
  };
  for (const b of index.bundles || []) {
    walk(path.join(b.dir, "Resources/public/js"), b.name.toLowerCase().replace(/bundle$/, "") + "/js", 12);
  }
  const aliases = index._platform && index._platform.get("js.alias");
  for (const [name, defs] of aliases || []) {
    if (!defs.some((d) => d.exact)) continue; // prefix aliases name folders, not modules
    let f = null;
    try { f = assets.moduleFile(index, name); } catch (e) { /* unresolvable */ }
    if (f) add(name, f);
  }
}

// Writes dir/<name> when its content changed since this server wrote it; returns whether it wrote.
function writeFile(dir, name, text, state) {
  const hash = crypto.createHash("sha1").update(text).digest("hex");
  const file = path.join(dir, name);
  if (state && state[name] === hash && fs.existsSync(file)) return false;
  const tmp = file + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
  if (state) state[name] = hash;
  return true;
}

// Writes dir/oro.json when its content changed; returns whether it wrote.
function write(index, dir, state) {
  return writeFile(dir, "oro.json", JSON.stringify(list(index)), state);
}

// translations.items.json: translations.json as the picker's items, [{label: key, description:
// "[locale domain] text", detail: "file:line"}]. The plugin shows them as they are: making tens of
// thousands of items is slow in its interpreted JavaScript.
function translationItems(data) {
  const out = [];
  for (const [file, locale, domain, keys] of data) {
    for (const [key, line, value] of keys) out.push({ label: key, description: "[" + locale + " " + domain + "] " + value, detail: file + ":" + (line + 1) });
  }
  return out;
}

// After each index build in a running server (platform.afterIndex): writes oro.json and
// translations.json (read only when that type is searched) to the storage folder when their
// content changed.
function afterIndex(index, dir) {
  if (!index._oroSymbols) index._oroSymbols = {};
  try { write(index, dir, index._oroSymbols); } catch (e) { index.log("cannot write oro.json: " + e.message); }
  let tr = null;
  try { tr = translations.list(index); writeFile(dir, "translations.json", JSON.stringify(tr), index._oroSymbols); } catch (e) { index.log("cannot write translations.json: " + e.message); }
  try { if (tr) writeFile(dir, "translations.items.json", JSON.stringify(translationItems(tr)), index._oroSymbols); } catch (e) { index.log("cannot write translations.items.json: " + e.message); }
}

module.exports = { list, write, afterIndex, translationItems, KINDS };
