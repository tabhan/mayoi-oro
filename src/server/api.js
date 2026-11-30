// Oro API config: Resources/config/oro/api.yml, api_frontend.yml and the other api_*.yml
// files (ApiBundle). Entities, their fields, actions and subresources, and the classes,
// services and files the options name.
// Platform kinds: "api.entity" (a key under api.entities), "api.alias" (a key under
// api.entity_aliases) and "api.ref" (a class in target_class and the like).
// Targets: "api.entity", "api.property" (a field or property path), "api.action", "api.sub",
// "api.info" (hover only) and "api.none" (a value that names nothing to open).
"use strict";
const fs = require("fs");
const path = require("path");
const yaml = require("./yaml");
const php = require("./php");
const { readText } = require("./files");

const posix = (f) => f.split(path.sep).join("/");
const API_FILE = /\/Resources\/config\/oro\/api(_[\w.\-]+)?\.yml$/;
const isApiFile = (f) => API_FILE.test(posix(f));

const ENTITY_REFS = new Set(["target_class", "request_target_class", "override_class"]); // classes that are API resources
const CLASS_KEYS = new Set(["form_type", "data_type"]);
const LIST_KEYS = new Set(["depends_on", "identifier_field_names", "inner_join_associations", "documentation_resource",
  "form_event_subscriber"]);
const NONE = { kind: "api.none" };

// method, URL after the entity's collection, what it does.
const ACTIONS = {
  get: ["GET", "/{id}", "Returns one entity."],
  get_list: ["GET", "", "Returns a list of entities (filters, sorting, paging)."],
  create: ["POST", "", "Creates an entity."],
  update: ["PATCH", "/{id}", "Updates an entity."],
  delete: ["DELETE", "/{id}", "Deletes an entity."],
  delete_list: ["DELETE", "", "Deletes the entities a filter matches."],
  update_list: ["PATCH", "", "Creates or updates many entities in one asynchronous batch request."],
  options: ["OPTIONS", "", "Returns the HTTP methods a resource allows."],
  get_subresource: ["GET", "/{id}/{association}", "Returns the entity or entities an association points to."],
  update_subresource: ["PATCH", "/{id}/{association}", "Updates through a sub-resource (custom logic)."],
  add_subresource: ["POST", "/{id}/{association}", "Adds through a sub-resource (custom logic)."],
  delete_subresource: ["DELETE", "/{id}/{association}", "Deletes through a sub-resource (custom logic)."],
  get_relationship: ["GET", "/{id}/relationships/{association}", "Returns the ids of the entities an association points to."],
  update_relationship: ["PATCH", "/{id}/relationships/{association}", "Replaces the entities an association points to."],
  add_relationship: ["POST", "/{id}/relationships/{association}", "Adds entities to a to-many association."],
  delete_relationship: ["DELETE", "/{id}/relationships/{association}", "Removes entities from a to-many association."],
};

const POLICIES = {
  all: "only the fields configured here are exposed; every other field is excluded.",
  custom_fields: "custom fields (added through entity extend) are excluded unless configured here; system fields stay.",
  none: "every field is exposed unless it has `exclude: true` (the default).",
};

// ---- YAML helpers ----
const norm = (s) => php.normalize(s);

// Direct children of the line at idx (and the entries of its inline { } map): Map key -> {value, valueCol, line, idx}.
function children(ls, idx) {
  const out = new Map();
  const l = ls[idx];
  if (!l) return out;
  let ind = -1;
  for (let i = idx + 1; i < ls.length; i++) {
    const x = ls[i];
    const xi = x.dash ? x.dashCol : x.indent;
    if (xi <= l.indent) break;
    if (ind < 0) ind = xi;
    if (xi === ind && x.key !== null && !x.dash && !out.has(x.key)) out.set(x.key, { value: x.value, valueCol: x.valueCol, line: x.line, idx: i });
  }
  if (l.value && l.value.startsWith("{")) {
    const m = yaml.inlineMap(l.value, l.valueCol);
    for (const k of Object.keys(m)) if (!out.has(k)) out.set(k, { value: m[k].value.trim(), valueCol: m[k].col, line: l.line, idx: -1 });
  }
  return out;
}

const scalar = (c) => (c && c.value && !/^[\[{~]/.test(c.value) && c.value !== "null" ? yaml.unquote(c.value) : null);

// The scalars of a value: one, or the items of a [a, b] list: [{text, col, len}].
function valueItems(value, col) {
  const one = (text, c) => { const q = /^['"]/.test(text) ? 1 : 0; return { text: yaml.unquote(text), col: c + q, len: text.length - 2 * q }; };
  if (value.startsWith("[")) {
    const end = value.lastIndexOf("]");
    return yaml.flowItems(value.slice(1, end < 0 ? undefined : end), col + 1).map((it) => one(it.text, it.col));
  }
  return [one(value, col)];
}

// ---- PHP: properties and what they point to ----
const BUILTIN = new Set(["int", "integer", "string", "bool", "boolean", "float", "double", "array", "mixed", "iterable", "object", "self",
  "static", "null", "false", "true", "callable", "void", "collection", "arraycollection", "persistentcollection"]);

function classText(index, cls) {
  const f = cls && index.autoload.file(cls);
  if (!f) return null;
  const text = readText(f);
  return text === null ? null : { file: f, text };
}

// The class a property declared at offset off holds: Doctrine's targetEntity, the declared type or @var.
function typeAt(text, off) {
  const ctx = php.imports(text);
  let pre = text.slice(Math.max(0, off - 2500), off);
  // From the end of the previous member: a code line ending in ; { or }.
  const re = /^[ \t]*(?!\*|\/\*|#\[)[^\n]*[;{}][ \t]*\r?$/gm;
  let m, cut = 0;
  while ((m = re.exec(pre))) cut = m.index + m[0].length;
  pre = pre.slice(cut);
  const full = (n) => (n.startsWith("\\") || !n.includes("\\") ? php.qualify(n, ctx) : n).replace(/^\\/, "");
  const te = /targetEntity\s*[:=]\s*(?:"([^"]+)"|'([^']+)'|([\w\\]+)::class)/.exec(pre);
  if (te) return te[3] ? php.qualify(te[3], ctx) : full((te[1] || te[2]).replace(/\\\\/g, "\\"));
  const usable = (n) => n && !BUILTIN.has(n.replace(/^\\/, "").split("\\").pop().toLowerCase());
  const decl = /(?:public|protected|private|var)\s+(?:(?:readonly|static)\s+)*\??([\w\\]+)\s+$/.exec(pre);
  if (decl && usable(decl[1])) return php.qualify(decl[1], ctx);
  const v = /@var\s+\??([\w\\]+)(\[\])?/.exec(pre);
  if (v && usable(v[1])) return php.qualify(v[1], ctx);
  return null;
}

// A property of cls (its parents and traits too): {file, line, character, length, type, owner} or null.
function findProperty(index, cls, name, depth) {
  depth = depth || 0;
  if (!/^\w+$/.test(name)) return null;
  const re = new RegExp("(?:public|protected|private|var)\\s+(?:(?:readonly|static)\\s+)*(?:\\??[\\w\\\\|&]+\\s+)?(\\$" + name + ")(?!\\w)");
  for (let i = 0; cls && i < 8 && depth < 4; i++) {
    const c = classText(index, cls);
    if (!c) return null;
    const m = re.exec(c.text);
    if (m) {
      const off = m.index + m[0].length - m[1].length;
      return Object.assign({ file: c.file, owner: norm(cls), type: typeAt(c.text, off) }, php.posOf(c.text, off, m[1].length));
    }
    for (const tr of php.traitsOf(c.text)) {
      const p = findProperty(index, tr, name, depth + 1);
      if (p) return p;
    }
    cls = php.parentOf(c.text, norm(cls).split("\\").pop());
  }
  return null;
}

// Where a property path ends: the property of its segment seg, else the getter of that name.
function locatePath(index, cls, segs, seg) {
  for (let i = 0; i < seg && cls; i++) {
    const p = findProperty(index, cls, segs[i]);
    cls = p ? p.type : null;
  }
  if (!cls) return null;
  const name = segs[seg];
  const p = findProperty(index, cls, name);
  if (p) return Object.assign(p, { cls: norm(cls), name: "$" + name });
  if (!/^\w+$/.test(name)) return null;
  for (const pre of ["get", "is", "has"]) {
    const meth = pre + name[0].toUpperCase() + name.slice(1);
    const l = index.autoload.locateMethod(cls, meth);
    if (l) return Object.assign(l, { cls: norm(cls), name: meth + "()", type: null });
  }
  return null;
}

// The class at the end of a property path of cls, or null.
function typeOfPath(index, cls, segs) {
  for (const s of segs) {
    const p = cls ? findProperty(index, cls, s) : null;
    cls = p ? p.type : null;
  }
  return cls || null;
}

// ---- where a line sits in the config ----
const memo = (fn) => { let v, done = false; return () => { if (!done) { v = fn(); done = true; } return v; }; };

// The entity a field or subresource line points to: its target_class, else the type of its property.
function lineTargetClass(index, ls, line, owner, mappedPath) {
  const ch = children(ls, ls.indexOf(line));
  const tc = scalar(ch.get("target_class"));
  if (tc && php.isClassName(tc)) return norm(tc);
  const pp = scalar(ch.get("property_path")) || mappedPath || line.key;
  if (!owner || pp === "_" || /[{}]/.test(pp)) return null;
  return typeOfPath(index, owner, pp.split("."));
}

// The property path the config gives a field name of a state's entity: in the fields of the
// same block, else (for the entity itself) in another file that configures it. Null when none.
function mapped(index, ls, st, name, file) {
  if (st.fl) {
    const fields = children(ls, ls.indexOf(st.fl)).get("fields");
    const f = fields && fields.idx >= 0 ? children(ls, fields.idx).get(name) : null;
    const pp = f && f.idx >= 0 ? scalar(children(ls, f.idx).get("property_path")) : null;
    if (pp) return pp;
  }
  if (!st.top) return null;
  const all = index.platformDefs("api.entity", st.entity).filter((d) => d.paths && d.paths[name]);
  const same = all.find((d) => path.basename(d.file) === path.basename(file || ""));
  return same ? same.paths[name] : all.length ? all[0].paths[name] : null;
}

// State after following the ancestor lines (chain[0] is api:):
// {mode, kind, cls() (class of property paths here), sub() (class of nested fields), line, entity, name,
//  fl (the line whose fields: map the field names of sub()), top (sub() is the entity itself)}.
function walk(index, ls, chain, file) {
  const sec = chain[1];
  if (!sec) return { mode: "root" };
  if (sec.key === "entity_aliases") {
    return chain.length === 2 ? { mode: "aliases" } : chain.length === 3 ? { mode: "aliasBody", entity: norm(chain[2].key) } : { mode: "opaque" };
  }
  if (sec.key !== "entities") return { mode: "opaque" };
  if (chain.length === 2) return { mode: "entities" };
  const root = norm(chain[2].key);
  const rootFn = () => root;
  let st = { mode: "body", kind: "entity", cls: rootFn, sub: rootFn, line: chain[2], entity: root, fl: chain[2], top: true };
  for (let i = 3; i < chain.length; i++) {
    const c = chain[i], k = c.key, prev = st;
    if (st.mode === "body") {
      if (k === "fields") st = Object.assign({}, prev, { mode: "fields", cls: prev.sub });
      else if (k === "filters" || k === "sorters") st = Object.assign({}, prev, { mode: "fsec", cls: prev.sub });
      else if (k === "actions") st = Object.assign({}, prev, { mode: "actions" });
      else if (k === "subresources") st = Object.assign({}, prev, { mode: "subs" });
      else if (k === "order_by") st = Object.assign({}, prev, { mode: "orderBy", cls: prev.sub });
      else return { mode: "opaque" };
    } else if (st.mode === "fields") {
      st = { mode: "body", kind: "field", cls: prev.cls, sub: memo(() => lineTargetClass(index, ls, c, prev.cls(), mapped(index, ls, prev, k, file))),
        line: c, entity: root, name: k, fl: c, top: false };
    } else if (st.mode === "fsec") {
      if (k !== "fields") return { mode: "opaque" };
      st = Object.assign({}, prev, { mode: "ffields" });
    } else if (st.mode === "ffields") {
      st = { mode: "body", kind: "filter", cls: prev.cls, sub: () => null, line: c, entity: root, name: k, fl: null, top: false };
    } else if (st.mode === "actions") {
      st = Object.assign({}, prev, { mode: "body", kind: "action", cls: prev.sub, action: k, line: c, subName: prev.kind === "sub" ? prev.name : null });
    } else if (st.mode === "subs") {
      const t = memo(() => lineTargetClass(index, ls, c, prev.sub(), mapped(index, ls, prev, k, file)));
      st = { mode: "body", kind: "sub", cls: t, sub: t, line: c, entity: root, name: k, fl: null, top: false };
    } else return { mode: "opaque" };
  }
  return st;
}

// ---- cursor ----
const within = (c, start, len) => c >= start && c <= start + len;

// A property path of cls with the cursor at offset rel in it (the last segment when rel is null).
function prop(cls, text, rel, field) {
  if (text === "_") return { kind: "api.info", text: "**property_path** `_`: the field is not mapped to a property of the entity (a computed field)." };
  if (!cls || /[{}]/.test(text) || !/^[\w.]+$/.test(text)) return NONE;
  const segs = text.split(".");
  let seg = segs.length - 1;
  if (rel !== null) {
    let end = 0;
    for (let i = 0; i < segs.length; i++) { end += segs[i].length + 1; if (rel < end) { seg = i; break; } }
  }
  return { kind: "api.property", cls, path: segs, seg, field: field || null };
}

function target(lang, text, pos, file, index) {
  if (lang !== "yaml" || !isApiFile(file)) return null;
  const ls = yaml.lines(text);
  const idx = ls.findIndex((x) => x.line === pos.line);
  if (idx < 0) return null;
  const chain = yaml.ancestors(ls, idx);
  if (!chain.length || chain[0].key !== "api") return null;
  return lineTarget(index, ls, ls[idx], chain, pos, file);
}

function lineTarget(index, ls, l, chain, pos, file) {
  const c = pos.character;
  const onKey = l.key !== null && l.keyLen > 0 && within(c, l.keyCol, l.keyLen);
  if (onKey) return keyTarget(index, ls, l, chain, pos, file);
  if (!l.value || c < l.valueCol) return null;
  if (l.key !== null && l.value.startsWith("{")) {
    // field: { property_path: x }: each entry as a line of its own below this one.
    const m = yaml.inlineMap(l.value, l.valueCol);
    for (const k of Object.keys(m)) {
      const v = m[k].value.trim();
      if (v && within(c, m[k].col, v.length)) {
        return lineTarget(index, ls, { line: l.line, key: k, keyCol: -1, keyLen: 0, value: v, valueCol: m[k].col, dash: false, indent: l.indent + 1 }, chain.concat([l]), pos, file);
      }
    }
    return null;
  }
  let key = l.key;
  if (key === null) {
    // A list item: the list's key is the last ancestor.
    if (!l.dash || chain.length < 3) return null;
    key = chain[chain.length - 1].key;
    if (!LIST_KEYS.has(key)) return null;
    chain = chain.slice(0, -1);
  }
  const it = valueItems(l.value, l.valueCol).find((x) => within(c, x.col, x.len));
  if (!it) return null;
  const st = walk(index, ls, chain, file);
  const v = it.text;
  if (st.mode === "aliasBody") {
    if (key === "override_class") return php.isClassName(v) ? { kind: "api.entity", name: norm(v) } : NONE;
    return null;
  }
  if (st.mode !== "body") return null;
  if (ENTITY_REFS.has(key)) return php.isClassName(v) ? { kind: "api.entity", name: norm(v) } : NONE;
  if (CLASS_KEYS.has(key)) return php.isClassName(v) ? { kind: "class", name: norm(v) } : NONE;
  switch (key) {
    case "property_path":
    case "depends_on":
      return prop(st.cls(), v, c - it.col);
    case "inner_join_associations":
      return prop(st.sub(), v, c - it.col);
    case "identifier_field_names": {
      // Field names: the property a field of that name is mapped to.
      const pp = mapped(index, ls, st, v, file);
      return pp ? prop(st.sub(), pp, null, v) : prop(st.sub(), v, c - it.col);
    }
    case "form_event_subscriber":
      return { kind: "service", id: v.replace(/^@/, "") };
    case "documentation_resource":
      return { kind: "file", path: v };
    case "exclusion_policy":
      return POLICIES[v] ? { kind: "api.info", text: "**exclusion_policy** `" + v + "`: " + POLICIES[v] } : NONE;
    default:
      return null; // acl_resource and free text keep their other meanings
  }
}

function keyTarget(index, ls, l, chain, pos, file) {
  const st = walk(index, ls, chain, file);
  const idx = ls.indexOf(l);
  const ch = idx >= 0 ? children(ls, idx) : new Map();
  switch (st.mode) {
    case "entities":
    case "aliases":
      return php.isClassName(l.key) ? { kind: "api.entity", name: norm(l.key), onKey: true, file, line: l.line } : null;
    case "fields":
    case "ffields": {
      // Its own property_path, else the one the entity's fields give the name.
      const pp = scalar(ch.get("property_path")) || mapped(index, ls, st, l.key, file);
      return prop(st.cls(), pp || l.key, null, l.key);
    }
    case "orderBy":
      return prop(st.cls(), l.key, pos.character - l.keyCol);
    case "actions": {
      if (!ACTIONS[l.key]) return null;
      const off = l.value === "false" || scalar(ch.get("exclude")) === "true";
      return { kind: "api.action", name: l.key, entity: st.entity, sub: st.kind === "sub" ? st.name : null, disabled: off, file };
    }
    case "subs": {
      // The association a field of that name is mapped to; none for a computed field.
      const pp = mapped(index, ls, st, l.key, file);
      const plain = !pp || (pp !== "_" && /^[\w.]+$/.test(pp));
      return { kind: "api.sub", name: l.key, entity: st.entity, cls: plain ? st.sub() : null, file,
        targetClass: lineTargetClass(index, ls, l, plain ? st.sub() : null, pp), path: (plain && pp ? pp : l.key).split(".") };
    }
    default:
      return null;
  }
}

// ---- index hooks ----
function indexFile(index, file, text) {
  if (!isApiFile(file) || !/^api\s*:/m.test(text)) return [];
  const ls = yaml.lines(text);
  const ancs = yaml.allAncestors(ls);
  const out = [];
  let cur = null, curKey = null;
  ls.forEach((l, i) => {
    const anc = ancs[i];
    if (anc[0] !== "api" || l.key === null) return;
    if (anc.length === 2 && !l.dash && (anc[1] === "entities" || anc[1] === "entity_aliases")) {
      curKey = l.key;
      cur = php.isClassName(l.key) ? { kind: anc[1] === "entities" ? "api.entity" : "api.alias", name: norm(l.key), line: l.line,
        character: l.keyCol, length: l.keyLen, sections: [], paths: {} } : null;
      if (cur) out.push(cur);
      return;
    }
    if (cur && anc.length === 3 && anc[2] === curKey && !l.dash) {
      if (cur.kind === "api.entity") cur.sections.push(l.key);
      else if ((l.key === "alias" || l.key === "plural_alias") && l.value) cur[l.key === "alias" ? "alias" : "plural"] = yaml.unquote(l.value);
    }
    // Field name -> property_path of the entity's own fields.
    if (cur && cur.kind === "api.entity" && anc.length === 5 && anc[2] === curKey && anc[3] === "fields" && l.key === "property_path" && l.value) {
      cur.paths[anc[4]] = yaml.unquote(l.value);
    }
    if (ENTITY_REFS.has(l.key) && l.value) {
      const it = valueItems(l.value, l.valueCol)[0];
      if (it && php.isClassName(it.text)) out.push({ kind: "api.ref", name: norm(it.text), line: l.line, character: it.col, length: it.len, key: l.key });
    }
  });
  return out;
}

// ---- lookups ----
const configs = (index, name) => index.platformDefs("api.entity", name).concat(index.platformDefs("api.alias", name));

function subPlace(index, t) {
  const p = t.cls ? locatePath(index, t.cls, t.path, t.path.length - 1) : null;
  if (p) return p;
  return t.targetClass ? index.autoload.locate(t.targetClass) : null;
}

function definitions(index, t) {
  if (!t || typeof t.kind !== "string" || !t.kind.startsWith("api.")) return null;
  if (t.kind === "api.property") {
    const p = locatePath(index, t.cls, t.path, t.seg);
    return p ? [p] : [];
  }
  if (t.kind === "api.sub") {
    const p = subPlace(index, t);
    return p ? [p] : [];
  }
  if (t.kind === "api.entity") {
    const out = [];
    const l = index.autoload.locate(t.name);
    if (l) out.push(l);
    // On the key: the other places that configure the entity too.
    if (t.onKey) for (const d of configs(index, t.name)) if (!(d.file === t.file && d.line === t.line)) out.push(d);
    return out;
  }
  return [];
}

// The entity's config entries and the options that name it; each place once.
async function references(index, t) {
  if (!t || t.kind !== "api.entity") return null;
  const seen = new Set();
  return configs(index, t.name).concat(index.platformDefs("api.ref", t.name))
    .filter((p) => { const k = p.file + ":" + p.line + ":" + p.character; return !seen.has(k) && seen.add(k); });
}

const rel = (index, f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r; };

// The plural alias an entity_aliases entry gives the entity, else a placeholder. Aliases differ
// per API type: the entry of the same file, else of a file of the same name.
function plural(index, name, file) {
  const all = index.platformDefs("api.alias", name).filter((x) => x.plural);
  const d = all.find((x) => x.file === file) || all.find((x) => path.basename(x.file) === path.basename(file || ""));
  return d ? d.plural : "{entity}";
}

function hover(index, t) {
  if (!t || typeof t.kind !== "string" || !t.kind.startsWith("api.")) return null;
  if (t.kind === "api.info") return t.text;
  if (t.kind === "api.entity") {
    const f = index.autoload.file(t.name);
    const lines = ["**API entity** `" + t.name + "`" + (f ? " — `" + rel(index, f) + "`" : " (not found through Composer autoload)")];
    const list = configs(index, t.name);
    if (list.length) lines.push("", "Configured in:");
    for (const d of list) {
      const what = d.kind === "api.alias" ? "entity_aliases" + (d.alias || d.plural ? ": alias `" + (d.alias || "?") + "`, plural `" + (d.plural || "?") + "`" : "")
        : "entities" + (d.sections && d.sections.length ? ": " + d.sections.join(", ") : "");
      lines.push("- `" + rel(index, d.file) + ":" + (d.line + 1) + "` (" + what + ")" + (t.onKey && d.file === t.file && d.line === t.line ? " ← here" : ""));
    }
    return lines.join("\n");
  }
  if (t.kind === "api.property") {
    const name = t.path.slice(0, t.seg + 1).join(".");
    const head = "**API " + (t.field ? "field** `" + t.field + "`" : "property path** `" + name + "`");
    const p = locatePath(index, t.cls, t.path, t.seg);
    if (!p) return head + ": no property `" + name + "` found in `" + t.cls + "` (a computed, extended or virtual field).";
    return head + " → `" + p.cls + "::" + p.name + "` in `" + rel(index, p.file) + ":" + (p.line + 1) + "`" + (p.type ? "\n\nPoints to `" + p.type + "`" : "");
  }
  if (t.kind === "api.action") {
    const a = ACTIONS[t.name];
    const url = "/api/" + plural(index, t.entity, t.file) + a[1].replace("{association}", t.sub || "{association}");
    const lines = ["**API action** `" + t.name + "`: " + a[0] + " `" + url + "`", "", a[2]];
    if (t.sub) lines.push("", "Here: for the sub-resource `" + t.sub + "` only.");
    if (t.disabled) lines.push("", "Disabled here (`false` is short for `exclude: true`).");
    return lines.join("\n");
  }
  if (t.kind === "api.sub") {
    const base = "/api/" + plural(index, t.entity, t.file) + "/{id}/";
    const lines = ["**API sub-resource** `" + t.name + "` of `" + t.entity + "`"];
    if (t.targetClass) lines.push("", "Target: `" + t.targetClass + "`");
    lines.push("", "- `" + base + t.name + "` (get_subresource, update_subresource, add_subresource, delete_subresource)",
      "- `" + base + "relationships/" + t.name + "` (get_relationship, update_relationship, add_relationship, delete_relationship)");
    const p = t.cls ? locatePath(index, t.cls, t.path, t.path.length - 1) : null;
    lines.push("", p ? "Association `" + p.cls + "::" + p.name + "` in `" + rel(index, p.file) + ":" + (p.line + 1) + "`"
      : "No association of this name found in the entity: a computed field or a custom sub-resource.");
    return lines.join("\n");
  }
  return null;
}

module.exports = { indexFile, target, definitions, references, hover, isApiFile, findProperty };
