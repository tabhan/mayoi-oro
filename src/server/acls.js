// Oro ACL resources: definitions (Resources/config/oro/acls.yml and #[Acl] attributes or
// @Acl annotations in PHP), the places that use an id, and the cursor targets, lookups and
// hover that follow. Platform kinds: "acl" (a definition) and "acl.ref" (a use found while
// indexing a config or PHP file). Uses in Twig, layout YAML and src/ PHP come from the lazy scan.
//
// Only calls and keys that take an ACL id are read, never plain strings:
//   YAML  acl_resource / acl_resource_id / acl: id (or [id]); is_granted('id') in expressions
//   Twig  is_granted('id')       PHP  isGranted('id'), #[AclAncestor('id')], #[IsGranted('id')]
// Arrays that start with a permission (acl_resource: [EDIT, $.data]) name no ACL: only items
// that look like an id (not all caps, no $ or :) count.
"use strict";
const fs = require("fs");
const path = require("path");
const yaml = require("./yaml");
const php = require("./php");

const posix = (f) => f.split(path.sep).join("/");
const ACLS_FILE = /\/Resources\/config\/oro\/acls\.yml$/;
const isAclsFile = (f) => ACLS_FILE.test(posix(f));

const ID = /^[A-Za-z][\w.\-]*$/;
const ALL_CAPS = /^[A-Z_]+$/; // permissions: VIEW, EDIT, ALLOWED
const plausible = (s) => ID.test(s) && !ALL_CAPS.test(s);
const YAML_KEYS = new Set(["acl_resource", "acl_resource_id", "acl"]);
const YAML_HINT = /\bacl(?:_resource(?:_id)?)?\s*:|is_granted\s*\(/;
const CALL = /\b(?:is_granted|[iI]sGranted)\s*\(\s*(['"])([^'"\n\\]+)\1/g;
const ATTR = /(?:#\[|@)\s*(?:[\w\\]*\\)?(AclAncestor|Acl)\s*\(/g;

// ---- offsets to positions ----
function starts(text) {
  const s = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) s.push(i + 1);
  return s;
}
function pos(st, off) {
  let a = 0, b = st.length - 1;
  while (a < b) { const m = (a + b + 1) >> 1; if (st[m] <= off) a = m; else b = m - 1; }
  return { line: a, character: off - st[a] };
}

// ---- PHP: attributes, annotations and calls ----
// Arguments of a call whose "(" is just before open: [{start, text}], stops at the matching ")".
function args(text, open) {
  const out = [];
  let depth = 1, q = null, from = open;
  const end = Math.min(text.length, open + 4000);
  for (let i = open; i < end; i++) {
    const c = text[i];
    if (q) { if (c === "\\") i++; else if (c === q) q = null; continue; }
    if (c === "'" || c === '"') q = c;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      if (--depth === 0) { out.push({ start: from, text: text.slice(from, i) }); return out; }
    } else if (c === "," && depth === 1) { out.push({ start: from, text: text.slice(from, i) }); from = i + 1; }
  }
  return out;
}

// {name, value: {text, start} | null} of one argument; name is null when positional.
function argument(a) {
  const m = /^\s*(\w+)\s*[:=](?![:=])\s*/.exec(a.text);
  const rest = m ? a.text.slice(m[0].length) : a.text;
  const base = a.start + (m ? m[0].length : 0);
  const lead = rest.length - rest.trimStart().length;
  const s = /^(['"])((?:\\.|(?!\1)[^\\])*)\1\s*$/.exec(rest.trim());
  return { name: m ? m[1] : null, raw: rest.trim(), value: s ? { text: s[2], start: base + lead + 1 } : null };
}

// Definitions ({id, ...}) and uses of ACL ids in PHP text.
function phpAcls(text) {
  const defs = [], refs = [];
  if (!/Acl|sGranted/.test(text)) return { defs, refs };
  const st = starts(text);
  const ctx = php.imports(text);
  const put = (list, v, extra) => list.push(Object.assign({ name: v.text }, pos(st, v.start), { length: v.text.length }, extra));
  let m;
  ATTR.lastIndex = 0;
  while ((m = ATTR.exec(text))) {
    const list = args(text, m.index + m[0].length).map(argument);
    if (m[1] === "AclAncestor") {
      const a = list.find((x) => x.name === "id" || x.name === "value") || list.find((x) => x.name === null);
      if (a && a.value && plausible(a.value.text)) put(refs, a.value, { source: "attribute" });
      continue;
    }
    const named = (n) => list.find((x) => x.name === n);
    const idArg = named("id") || list.find((x) => x.name === null);
    if (!idArg || !idArg.value || !ID.test(idArg.value.text)) continue;
    const str = (n) => { const a = named(n); return a && a.value ? a.value.text : undefined; };
    const c = named("class");
    let cls;
    if (c) cls = c.value ? c.value.text.replace(/\\\\/g, "\\") : /^(.+)::class$/.test(c.raw) ? php.qualify(/^(.+)::class$/.exec(c.raw)[1].trim(), ctx) : undefined;
    put(defs, idArg.value, { source: "attribute", type: str("type"), permission: str("permission"), cls, label: str("label") });
  }
  CALL.lastIndex = 0;
  while ((m = CALL.exec(text))) {
    if (plausible(m[2])) put(refs, { text: m[2], start: m.index + m[0].indexOf(m[2], m[0].indexOf(m[1]) + 1) }, { source: "call" });
  }
  return { defs, refs };
}

// ---- Twig ----
function twigRefs(text) {
  const out = [];
  if (text.indexOf("is_granted") < 0) return out;
  const st = starts(text);
  const re = /\bis_granted\s*\(\s*(['"])([^'"\n\\]+)\1/g;
  let m;
  while ((m = re.exec(text))) {
    if (plausible(m[2])) out.push(Object.assign({ name: m[2] }, pos(st, m.index + m[0].lastIndexOf(m[2])), { length: m[2].length }));
  }
  return out;
}

// ---- YAML ----
// Ids a line gives to an ACL key: [{name, col}]. anc: ancestor keys of the line.
function yamlValues(l, anc) {
  const clean = (it) => { const q = /^['"]/.test(it.text) ? 1 : 0; return { name: yaml.unquote(it.text), col: it.col + q }; };
  let items = null;
  if (l.key !== null && YAML_KEYS.has(l.key) && l.value) {
    if (l.value.startsWith("[")) {
      const end = l.value.lastIndexOf("]");
      items = yaml.flowItems(l.value.slice(1, end < 0 ? undefined : end), l.valueCol + 1);
    } else items = [{ text: l.value, col: l.valueCol }];
  } else if (l.key === null && l.dash && l.value && anc[anc.length - 1] === "acl") items = [{ text: l.value, col: l.valueCol }];
  return items ? items.map(clean).filter((x) => plausible(x.name)) : [];
}

function yamlRefs(text) {
  const out = [];
  if (!YAML_HINT.test(text)) return out;
  const ls = yaml.lines(text);
  const ancs = yaml.allAncestors(ls);
  const src = text.split("\n");
  ls.forEach((l, i) => {
    for (const v of yamlValues(l, ancs[i])) out.push({ name: v.name, line: l.line, character: v.col, length: v.name.length });
    const line = src[l.line];
    if (line.indexOf("is_granted") < 0) return;
    const re = /\bis_granted\s*\(\s*(['"])([^'"\n\\]+)\1/g;
    let m;
    while ((m = re.exec(line))) if (plausible(m[2])) out.push({ name: m[2], line: l.line, character: m.index + m[0].lastIndexOf(m[2]), length: m[2].length });
  });
  return out;
}

// Definitions of one acls.yml: the keys under acls:, with type, permission, class and label.
function yamlDefs(text) {
  const ls = yaml.lines(text);
  const ancs = yaml.allAncestors(ls);
  const out = [];
  let cur = null;
  ls.forEach((l, i) => {
    if (l.key === null || l.dash) return;
    const anc = ancs[i];
    if (anc.length === 1 && anc[0] === "acls") {
      cur = { kind: "acl", name: l.key, line: l.line, character: l.keyCol, length: l.keyLen, source: "yaml" };
      out.push(cur);
    } else if (anc.length === 2 && anc[0] === "acls" && cur && l.value) {
      const v = yaml.unquote(l.value);
      if (l.key === "type" || l.key === "permission" || l.key === "label") cur[l.key] = v;
      else if (l.key === "class") cur.cls = v.replace(/^\\/, "");
    }
  });
  return out;
}

// ---- index hooks ----
// Oro reads #[Acl] from every bundle's Controller folder, also those no routing import reaches
// (REST controllers). All PHP files below it, so the folder is indexed as a whole.
const SKIP_DIRS = new Set(["Tests", "Test", "node_modules", "Resources", "Fixtures"]);
function phpTree(dir, out, depth) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of ents) {
    if (e.isDirectory()) { if (depth > 0 && !SKIP_DIRS.has(e.name) && !e.name.startsWith(".")) phpTree(path.join(dir, e.name), out, depth - 1); }
    else if (e.name.endsWith(".php")) out.push(path.join(dir, e.name));
  }
}

function extraFiles(index, discovered) {
  const out = [];
  for (const b of discovered.bundles || []) phpTree(path.join(b.dir, "Controller"), out, 5);
  return out;
}

function indexFile(index, file, text) {
  if (/\.php$/.test(file)) {
    const r = phpAcls(text);
    return r.defs.map((d) => Object.assign({ kind: "acl" }, d)).concat(r.refs.map((d) => Object.assign({ kind: "acl.ref" }, d)));
  }
  if (!/\.ya?ml$/.test(file)) return [];
  const out = isAclsFile(file) && /^acls\s*:/m.test(text) ? yamlDefs(text) : [];
  return out.concat(yamlRefs(text).map((d) => Object.assign({ kind: "acl.ref" }, d)));
}

const known = (index, name) => index.platformDefs("acl", name).length > 0;

// Uses in Twig, layout YAML and PHP of the lazy scan; only ids with a definition.
function usages(index, text, file) {
  if (!index._platform || !index._platform.has("acl")) return [];
  let list;
  if (/\.twig$/.test(file)) list = twigRefs(text);
  else if (/\.php$/.test(file)) list = phpAcls(text).refs;
  else if (/\.ya?ml$/.test(file)) list = yamlRefs(text);
  else return [];
  return list.filter((u) => known(index, u.name)).map((u) => ({ type: "acl", id: u.name, line: u.line, character: u.character, length: u.length }));
}

// ---- cursor ----
const inside = (p, pt) => pt.line === p.line && pt.character >= p.character && pt.character <= p.character + p.length;

// Fields of the bindings item at line idx: {class, method} as {value, col}, for a flow map
// ({class: X, method: y}) and a block item (- class: X, then method: y).
function binding(ls, idx) {
  const l = ls[idx];
  if (l.key === null && l.dash && l.value && l.value.startsWith("{")) {
    const m = yaml.inlineMap(l.value, l.valueCol);
    for (const k in m) m[k].line = l.line;
    return m;
  }
  if (l.key === null) return null;
  let a = idx;
  while (a >= 0 && !(ls[a].dash && ls[a].indent === l.indent)) { if (ls[a].indent < l.indent) return null; a--; }
  if (a < 0) return null;
  const out = {};
  for (let i = a; i < ls.length; i++) {
    const x = ls[i];
    if (i > a && (x.dash || x.indent !== l.indent)) break;
    if (x.key !== null && x.value) out[x.key] = { value: x.value, col: x.valueCol, line: x.line };
  }
  return out;
}

function yamlTarget(text, p, file, index) {
  const ls = yaml.lines(text);
  const idx = ls.findIndex((l) => l.line === p.line);
  const l = ls[idx];
  if (!l) return null;
  const anc = yaml.allAncestors(ls)[idx];
  if (isAclsFile(file) && anc[0] === "acls") {
    if (l.key !== null && !l.dash && anc.length === 1 && p.character >= l.keyCol && p.character <= l.keyCol + l.keyLen) {
      return { kind: "acl", name: l.key, useReferences: true };
    }
    if (anc.length === 3 && anc[2] === "bindings") {
      const f = binding(ls, idx);
      // The value of a binding field when the cursor is on it.
      const at = (x) => {
        if (!x || x.line !== p.line) return null;
        const q = /^['"]/.test(x.value.trim()) ? 1 : 0, n = yaml.unquote(x.value.trim());
        return p.character >= x.col + q && p.character <= x.col + q + n.length ? n : null;
      };
      const cls = f && f.class && at(f.class);
      if (cls && php.isClassName(cls)) return { kind: "class", name: php.normalize(cls) };
      const m = f && f.method && at(f.method);
      const owner = f && f.class && yaml.unquote(f.class.value.trim());
      if (m && owner && php.isClassName(owner)) return { kind: "method", cls: php.normalize(owner), name: m };
    }
  }
  for (const v of yamlValues(l, anc)) {
    if (p.character >= v.col && p.character <= v.col + v.name.length && known(index, v.name)) return { kind: "acl", name: v.name };
  }
  const line = (text.split("\n")[p.line] || "").replace(/\r$/, "");
  const re = /\bis_granted\s*\(\s*(['"])([^'"\n\\]+)\1/g;
  let m;
  while ((m = re.exec(line))) {
    const col = m.index + m[0].lastIndexOf(m[2]);
    if (p.character >= col && p.character <= col + m[2].length && known(index, m[2])) return { kind: "acl", name: m[2] };
  }
  return null;
}

// YAML: acl keys and acls.yml, before the other string meanings (the key names the id).
function target(lang, text, p, file, index) {
  return lang === "yaml" ? yamlTarget(text, p, file, index) : null;
}

// Twig and PHP: ids in the calls above. Services, parameters and routes of the same name keep the string.
function callTarget(lang, text, p, file, index, base) {
  if (lang !== "twig" && lang !== "php") return null;
  if (!index._platform || !index._platform.has("acl")) return null;
  if (lang === "php") {
    const r = phpAcls(text);
    const d = r.defs.find((x) => inside(x, p));
    if (d) return { kind: "acl", name: d.name, useReferences: true };
    const u = r.refs.find((x) => inside(x, p));
    if (!u) return null;
    return claimed(index, u.name, base) ? null : known(index, u.name) ? { kind: "acl", name: u.name } : null;
  }
  const u = twigRefs(text).find((x) => inside(x, p));
  return u && !claimed(index, u.name, base) && known(index, u.name) ? { kind: "acl", name: u.name } : null;
}

function claimed(index, name, base) {
  if (base && base.kind !== "maybeService") return true;
  return !!(index.service(name).length || index.param(name).length || index.route(name).length);
}

const isAcl = (t) => t && t.kind === "acl";

function definitions(index, t) {
  return isAcl(t) ? index.platformDefs("acl", t.name) : null;
}

// Definitions and uses; each place once.
async function references(index, t) {
  if (!isAcl(t)) return null;
  const u = await index.usages();
  const all = index.platformDefs("acl", t.name).concat(index.platformDefs("acl.ref", t.name),
    u.list.filter((x) => x.type === "acl" && x.id === t.name));
  const seen = new Set();
  return all.filter((p) => { const k = p.file + ":" + p.line + ":" + p.character; return !seen.has(k) && seen.add(k); });
}

function hover(index, t) {
  if (!isAcl(t)) return null;
  const defs = index.platformDefs("acl", t.name);
  if (!defs.length) return null;
  const rel = (f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r; };
  const lines = ["**ACL** `" + t.name + "`"];
  for (const d of defs) {
    const bits = [d.source === "yaml" ? "acls.yml" : "attribute"];
    if (d.type) bits.push("type " + d.type);
    if (d.permission) bits.push("permission " + d.permission);
    if (d.cls) bits.push("class `" + d.cls + "`");
    lines.push("- `" + rel(d.file) + ":" + (d.line + 1) + "` (" + bits.join(", ") + ")");
  }
  return lines.join("\n");
}

module.exports = { extraFiles, indexFile, usages, target, callTarget, definitions, references, hover, isAclsFile, phpAcls, yamlRefs, twigRefs };
