// oro.json in the storage folder (next to routes.json), for the Go to Oro Definition command:
// the datagrids, operations, action groups, ACL resources, workflows and menus the index knows,
// as [{type, name, file (relative to the project), line}].
"use strict";
const fs = require("fs");
const path = require("path");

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
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return out.sort((a, b) => cmp(a.name, b.name) || cmp(a.type, b.type) || cmp(a.file, b.file) || a.line - b.line);
}

// Writes dir/oro.json when its content changed; returns whether it wrote.
function write(index, dir, state) {
  const text = JSON.stringify(list(index));
  if (state && state.text === text) return false;
  if (state) state.text = text;
  const file = path.join(dir, "oro.json");
  const tmp = file + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
  return true;
}

// In a running server (its index has the onRoutes callback that writes routes.json), writes
// oro.json after each rebuild of the index as well. Called for every indexed file; hooks once.
function watch(index) {
  if (index._oroSymbols || !index.onRoutes) return;
  const state = { text: "", timer: null };
  index._oroSymbols = state;
  const routes = index.onRoutes;
  index.onRoutes = () => {
    routes();
    clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      try { write(index, path.dirname(process.argv[1] || "."), state); } catch (e) { index.log("cannot write oro.json: " + e.message); }
    }, 1000);
  };
}

module.exports = { list, write, watch, KINDS };
