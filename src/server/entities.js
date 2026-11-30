// Where Oro configures a class (mostly entities): the class names of every
// Resources/config/oro/*.yml (datagrids, workflows, operations, processes, features, entity.yml,
// bundles.yml ...), joined with what the other modules index (API, search, ACL) and with the
// attributes of the class itself (#[Config], #[ORM\Table]).
// Platform kind: "entity.use" (a class name in an Oro config file: what, owner, role).
// Nothing here is a target of its own: it adds to the hover and references of a class name
// and of a class declaration (platform.hoverMore / referencesMore).
"use strict";
const fs = require("fs");
const path = require("path");
const { readText } = require("./files");
const yaml = require("./yaml");

const posix = (f) => f.split(path.sep).join("/");
const ORO = /\/config\/oro\/([\w.\-]+?)(?:\.ya?ml|\/.+\.ya?ml)$/;
// Files other modules index by class already (api.js, oroconfigs.js, acls.js) or that name no class.
const SKIP = /^(api(_.*)?|search|website_search|acls|routing.*|jsmodules|assets|navigation)$/;
const CLASS = /(?<![\w\\%@$.\/-])\\?([A-Za-z_]\w*(?:\\{1,2}[A-Za-z_]\w*){2,})(?![\w\\])/g;
const OWNERS = { datagrids: "datagrid", workflows: "workflow", operations: "operation", action_groups: "action group", features: "feature" };
const ORDER = ["bundles.yml", "entity.yml", "datagrid", "API", "search", "website search", "ACL", "workflow", "operation", "action group", "process", "feature"];
const PER_KIND = 5; // hover lines per kind of place
const rel = (index, f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r; };

// The class names of one Oro config file, each with the entry it belongs to.
function indexFile(index, file, text) {
  const m = ORO.exec(posix(file));
  if (!m || SKIP.test(m[1]) || text.indexOf("\\") < 0) return [];
  const sec = m[1];
  const ls = yaml.lines(text), ancs = yaml.allAncestors(ls), src = text.split("\n");
  const out = [];
  ls.forEach((l, i) => {
    const line = src[l.line];
    if (line.indexOf("\\") < 0) return;
    const anc = ancs[i];
    CLASS.lastIndex = 0;
    let c;
    while ((c = CLASS.exec(line))) {
      const col = c.index + c[0].length - c[1].length;
      const onKey = l.key !== null && col >= l.keyCol && col < l.keyCol + l.keyLen;
      let last = anc[anc.length - 1];
      if ((last === "left" || last === "inner") && anc.length > 1) last = anc[anc.length - 2]; // query joins
      let role = onKey || l.key === null ? last : l.key, what = sec + ".yml", owner = "";
      if (OWNERS[anc[0]] && anc.length > 1) { what = OWNERS[anc[0]]; owner = anc[1]; }
      else if (anc[0] === "processes" && anc.length > 2) { what = anc[1] === "definitions" ? "process" : "process trigger"; owner = anc[2]; }
      else if (sec === "bundles") { const p = /\bpriority\s*:\s*(-?\d+)/.exec(line); role = p ? "priority " + p[1] : ""; }
      else if (anc.length > 1) owner = anc[1];
      out.push({ kind: "entity.use", name: c[1].replace(/\\\\/g, "\\"), what, owner, role: role && role !== owner ? role : "",
        line: l.line, character: col, length: c[1].length });
    }
  });
  return out;
}

// ACL resources by the class they protect (acls.js keeps them by id).
const aclCache = new WeakMap();
function aclsOf(index, name) {
  const all = index._platform && index._platform.get("acl");
  if (!all) return [];
  let m = aclCache.get(index._platform); // a new map with every change of the platform's entries
  if (!m) {
    m = new Map();
    for (const defs of all.values()) for (const d of defs) if (d.cls) { if (!m.has(d.cls)) m.set(d.cls, []); m.get(d.cls).push(d); }
    aclCache.set(index._platform, m);
  }
  return m.get(name) || [];
}

// Every place that configures the class: [{what, owner, role, file, line, character, length}].
function places(index, name) {
  const out = index.platformDefs("entity.use", name).slice();
  const add = (list, f) => { for (const d of list) out.push(Object.assign({}, d, { owner: "", role: "" }, f(d))); };
  add(index.platformDefs("api.entity", name), (d) => ({ what: "API", owner: path.basename(d.file), role: "entities" }));
  add(index.platformDefs("api.alias", name), (d) => ({ what: "API", owner: path.basename(d.file), role: d.alias ? "alias " + d.alias : "entity_aliases" }));
  add(index.platformDefs("api.ref", name), (d) => ({ what: "API", owner: path.basename(d.file), role: d.key }));
  add(index.platformDefs("search.entity", name), (d) => ({ what: d.source === "search" ? "search" : "website search", role: d.alias ? "alias " + d.alias : "" }));
  add(aclsOf(index, name), (d) => ({ what: "ACL", owner: d.name, role: d.permission || d.type || "" }));
  const rank = (p) => { const i = ORDER.indexOf(p.what); return i < 0 ? ORDER.length : i; };
  return out.map((p, i) => [p, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]);
}

// The first-level keys of an attribute's defaultValues: ['entity' => [...], 'ownership' => [...]].
function scopes(body) {
  const at = body.search(/\bdefaultValues\s*:\s*\[/);
  if (at < 0) return [];
  const out = [];
  let depth = 0, q = null;
  for (let i = body.indexOf("[", at); i < body.length; i++) {
    const c = body[i];
    if (q) { if (c === "\\") i++; else if (c === q) q = null; continue; }
    if (c === "'" || c === '"') {
      const m = depth === 1 && /^(['"])(\w+)\1\s*=>/.exec(body.slice(i, i + 80));
      if (m) { out.push(m[2]); i += m[0].length - 1; } else q = c;
    } else if (c === "[" || c === "(") depth++;
    else if (c === "]" || c === ")") { if (--depth <= 0) break; }
  }
  return out;
}

// What the class file says about the entity: its table, repository and #[Config] attribute.
function ownConfig(index, name) {
  const file = index.autoload.file(name);
  if (!file) return [];
  let text = index.open.get(file);
  if (text === undefined) text = readText(file);
  if (text === null) return [];
  const end = text.search(/^[^\n*/#]*?\b(?:class|interface|trait|enum)\s+\w/m);
  const head = end < 0 ? text : text.slice(0, end);
  const lineOf = (i) => head.slice(0, i).split("\n").length;
  const out = [];
  const table = /(?:#\[|@)ORM\\Table\(\s*(?:name\s*[:=]\s*)?['"]([\w.]+)['"]/.exec(head);
  if (table) {
    const repo = /repositoryClass\s*[:=]\s*['"]?\\?([\w\\]+?)(?:::class|['"])/.exec(head);
    out.push("- table `" + table[1] + "`" + (repo ? ", repository `" + repo[1].split("\\").pop() + "`" : "") + " at `" + rel(index, file) + ":" + lineOf(table.index) + "`");
  }
  const cfg = /(?:#\[|@)(?:[\w\\]*\\)?Config\s*\(/.exec(head);
  if (cfg) {
    const body = head.slice(cfg.index);
    const routes = [...body.matchAll(/\broute\w*\s*[:=]\s*['"]([\w.\-]+)['"]/g)].map((x) => "`" + x[1] + "`");
    const sc = scopes(body);
    out.push("- `#[Config]` at `" + rel(index, file) + ":" + lineOf(cfg.index) + "`" + (routes.length ? ", routes " + routes.join(", ") : "")
      + (sc.length ? ", scopes " + sc.join(", ") : ""));
  }
  return out;
}

const className = (t) => (t && (t.kind === "class" || t.kind === "declaration" || t.kind === "api.entity") ? t.name : null);

// Markdown for the hover of a class name or declaration, or null. skip: kinds of places the
// hover shows already ("API", "search").
function hover(index, t, skip) {
  const name = className(t);
  if (!name) return null;
  const list = places(index, name).filter((p) => !(skip || []).includes(p.what) && p.role !== "target_class");
  const own = ownConfig(index, name);
  if (!list.length && !own.length) return null;
  // One line per entry: its roles joined.
  const groups = new Map();
  for (const p of list) {
    const k = p.what + "\0" + p.owner + "\0" + p.file;
    if (!groups.has(k)) groups.set(k, { p, roles: [] });
    if (p.role && !groups.get(k).roles.includes(p.role)) groups.get(k).roles.push(p.role);
  }
  const lines = ["**Oro configuration** of `" + name.split("\\").pop() + "`"].concat(own);
  // A few entries of each kind, so that every kind shows.
  const shown = new Map();
  for (const { p, roles } of groups.values()) {
    const kind = ORDER.includes(p.what) ? p.what : "other";
    const n = (shown.get(kind) || 0) + 1;
    shown.set(kind, n);
    if (n > PER_KIND) continue;
    lines.push("- " + p.what + (p.owner ? " `" + p.owner + "`" : "") + (roles.length ? " (" + roles.join(", ") + ")" : "")
      + " in `" + rel(index, p.file) + ":" + (p.line + 1) + "`");
  }
  const rest = [...shown].filter(([, n]) => n > PER_KIND).map(([what, n]) => (n - PER_KIND) + " × " + what);
  if (rest.length) lines.push("- … and " + rest.join(", ") + " (Find References lists all)");
  return lines.join("\n");
}

// The places for Find References on a class name or declaration, or null.
function references(index, t) {
  const name = className(t);
  return name && t.kind !== "api.entity" ? places(index, name) : null;
}

module.exports = { indexFile, places, hover, references };
