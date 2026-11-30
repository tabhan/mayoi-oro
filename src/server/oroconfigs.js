// Named entries of Oro's smaller config files (Resources/config/oro/*.yml), and the helpers the
// config modules share (sysconfig.js, features.js).
//
//   placeholders.yml    placeholders.placeholders.<name> ("placeholder"), placeholders.items.<item>
//                       ("placeholder.item"), <name>.items.<item> ("placeholder.item.ref")
//   processes.yml       processes.definitions.<name> ("process"); triggers keys and
//                       exclude_definitions values ("process.ref")
//   dashboards.yml      dashboards.widgets.<name> ("dashboard.widget")
//   acl_categories.yml  acl_categories.<name> ("acl.category"); category: values of acls.yml and of
//                       #[Acl] attributes ("acl.category.ref")
//   search.yml, website_search.yml   entity keys ("search.entity", for the hover of the class)
//
// A target is {kind, name} with one of the kinds in LABEL; its uses are the platform entries of
// kind + ".ref" and the usages of type kind from the lazy scan.
"use strict";
const path = require("path");
const yaml = require("./yaml");
const php = require("./php");

const posix = (f) => f.split(path.sep).join("/");
const ORO = /\/config\/oro\/([\w.\-]+)\.ya?ml$/;
// "features" for <bundle>/Resources/config/oro/features.yml (and the application's config/oro/), else null.
const oroName = (f) => { const m = ORO.exec(posix(f)); return m ? m[1] : null; };
const rel = (index, f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r; };
const NAME = /^[\w][\w.\-]*$/;

const LABEL = { feature: "feature", "config.group": "system configuration group", placeholder: "placeholder",
  "placeholder.item": "placeholder item", process: "process", "dashboard.widget": "dashboard widget", "acl.category": "ACL category" };

// ---- shared helpers ----
function read(text) {
  const ls = yaml.lines(text);
  return { ls, ancs: yaml.allAncestors(ls) };
}

const clean = (it) => { const q = /^['"]/.test(it.text) ? 1 : 0; return { text: yaml.unquote(it.text), col: it.col + q }; };

// The names a line lists for a key: {key, depth, items: [{text, col}]} for `key: a`, `key: [a, b]`
// and `- a` below `key:`; depth is the number of ancestors of the key.
function listed(l, anc) {
  let key, depth, items;
  if (l.key !== null) {
    if (l.dash || !l.value || l.value.startsWith("{")) return null;
    key = l.key; depth = anc.length;
    if (l.value.startsWith("[")) {
      const end = l.value.lastIndexOf("]");
      items = yaml.flowItems(l.value.slice(1, end < 0 ? undefined : end), l.valueCol + 1);
    } else items = [{ text: l.value, col: l.valueCol }];
  } else {
    if (!l.dash || !l.value || /^[[{]/.test(l.value) || !anc.length) return null;
    key = anc[anc.length - 1]; depth = anc.length - 1;
    items = [{ text: l.value, col: l.valueCol }];
  }
  return { key, depth, items: items.map(clean).filter((x) => NAME.test(x.text)) };
}

// A platform entry for the key of a line, and for a listed name.
const def = (kind, l, extra) => Object.assign({ kind, name: l.key, line: l.line, character: l.keyCol + (l.keyLen > l.key.length ? 1 : 0),
  length: l.key.length }, extra);
const ref = (kind, it, line, extra) => Object.assign({ kind, name: it.text, line, character: it.col, length: it.text.length }, extra);

const onKey = (l, pos) => l.key !== null && pos.character >= l.keyCol && pos.character <= l.keyCol + l.keyLen;
const hit = (list, pos) => list.find((x) => pos.character >= x.col && pos.character <= x.col + x.text.length) || null;
const lineAt = (text, pos) => (text.split("\n")[pos.line] || "").replace(/\r$/, "");

// The names a global RegExp finds in a line: the name is the last group and ends the match.
function scan(re, line) {
  const out = [];
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(line))) {
    const n = m[m.length - 1];
    out.push({ text: n, col: m.index + m[0].length - n.length });
  }
  return out;
}

// scan() over the lines of a text that pass hint: [{name, line, character, length}].
function scanText(text, hint, re) {
  const out = [];
  if (!hint.test(text)) return out;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (!hint.test(lines[i])) continue;
    for (const x of scan(re, lines[i])) out.push({ name: x.text, line: i, character: x.col, length: x.text.length });
  }
  return out;
}

const uniq = (list) => {
  const seen = new Set();
  return list.filter((p) => { const k = p.file + ":" + p.line + ":" + p.character; return !seen.has(k) && seen.add(k); });
};

const known = (index, kind, name) => index.platformDefs(kind, name).length > 0;
const has = (index, kind) => !!(index._platform && index._platform.has(kind));
// Entries of a platform kind, whatever their name.
const all = (index, kind) => (has(index, kind) ? [...index._platform.get(kind).values()].flat() : []);

// ---- index ----
const PLACEHOLDER_TWIG = /(?:\{%-?\s*placeholder\s+|\bplaceholder\(\s*['"])([\w.\-]+)/g;
const CATEGORY_PHP = /\bcategory\s*[:=]\s*['"]([\w.\-]+)/g;
const INFO = { "placeholder.item": ["template", "action"], process: ["entity"], "dashboard.widget": ["route"] };

function indexFile(index, file, text) {
  if (/\.php$/.test(file)) {
    return /Acl\b/.test(text) ? scanText(text, /category/, CATEGORY_PHP).map((x) => Object.assign({ kind: "acl.category.ref" }, x)) : [];
  }
  const n = oroName(file);
  if (!n || !/^(placeholders|processes|dashboards|acl_categories|acls|search|website_search)$/.test(n)) return [];
  const { ls, ancs } = read(text);
  const out = [];
  let cur = null;
  ls.forEach((l, i) => {
    const a = ancs[i];
    const key = l.key !== null && !l.dash;
    const add = (kind, extra) => { cur = def(kind, l, extra); out.push(cur); };
    if (n === "search" || n === "website_search") {
      const d = n === "search" ? 1 : 0;
      if (d && a[0] !== "search") return;
      if (key && a.length === d && php.isClassName(l.key)) add("search.entity", { name: php.normalize(l.key), source: n });
      else if (key && a.length === d + 1 && l.key === "alias" && cur && l.value) cur.alias = yaml.unquote(l.value);
      return;
    }
    if (n === "acls") {
      if (key && a.length === 2 && a[0] === "acls" && l.key === "category" && l.value) out.push(ref("acl.category.ref", clean({ text: l.value, col: l.valueCol }), l.line));
      return;
    }
    if (n === "acl_categories") { if (key && a.length === 1 && a[0] === n) add("acl.category"); return; }
    if (a[0] !== n) return;
    const sub = a[1];
    if (n === "placeholders") {
      if (key && a.length === 2 && sub === "placeholders") add("placeholder");
      else if (key && a.length === 2 && sub === "items") add("placeholder.item");
      else if (key && a.length === 4 && sub === "placeholders" && a[3] === "items") out.push(def("placeholder.item.ref", l, { placeholder: a[2] }));
    } else if (n === "processes") {
      if (key && a.length === 2 && sub === "definitions") add("process");
      else if (key && a.length === 2 && sub === "triggers") out.push(def("process.ref", l));
      else if (a.length >= 3 && sub === "definitions") {
        const lst = listed(l, a);
        if (lst && lst.depth === 3 && lst.key === "exclude_definitions") for (const it of lst.items) out.push(ref("process.ref", it, l.line));
      }
    } else if (n === "dashboards" && key && a.length === 2 && sub === "widgets") add("dashboard.widget");
    // What the hover shows next to a definition: its template, entity or route.
    if (key && a.length === 3 && cur && a[2] === cur.name && l.value && (INFO[cur.kind] || []).includes(l.key)) {
      cur.info = (cur.info ? cur.info + ", " : "") + l.key + " `" + yaml.unquote(l.value) + "`";
    }
  });
  return out;
}

// Placeholders a template renders: {% placeholder name %} and placeholder('name').
function usages(index, text, file) {
  if (!/\.twig$/.test(file) || !has(index, "placeholder")) return [];
  return scanText(text, /placeholder/, PLACEHOLDER_TWIG).filter((x) => known(index, "placeholder", x.name))
    .map((x) => ({ type: "placeholder", id: x.name, line: x.line, character: x.character, length: x.length }));
}

// ---- cursor ----
// Keys and names of the files above, and the calls that name a placeholder or an ACL category.
function target(lang, text, pos, file, index) {
  if (lang === "twig") {
    const x = hit(scan(PLACEHOLDER_TWIG, lineAt(text, pos)), pos);
    return x && known(index, "placeholder", x.text) ? { kind: "placeholder", name: x.text } : null;
  }
  if (lang === "php") {
    if (!/Acl\b/.test(text)) return null;
    const x = hit(scan(CATEGORY_PHP, lineAt(text, pos)), pos);
    return x && known(index, "acl.category", x.text) ? { kind: "acl.category", name: x.text } : null;
  }
  const n = lang === "yaml" ? oroName(file) : null;
  if (!n || !/^(placeholders|processes|dashboards|acl_categories|acls)$/.test(n)) return null;
  const { ls, ancs } = read(text);
  const idx = ls.findIndex((l) => l.line === pos.line);
  const l = ls[idx];
  if (!l) return null;
  const a = ancs[idx];
  const key = !l.dash && onKey(l, pos);
  const own = (kind) => ({ kind, name: l.key, useReferences: true });
  if (n === "acls") {
    const v = l.key === "category" && a.length === 2 && l.value ? clean({ text: l.value, col: l.valueCol }) : null;
    return v && hit([v], pos) && known(index, "acl.category", v.text) ? { kind: "acl.category", name: v.text } : null;
  }
  if (a[0] !== n) return null;
  if (n === "acl_categories") return key && a.length === 1 ? own("acl.category") : null;
  if (n === "dashboards") return key && a.length === 2 && a[1] === "widgets" ? own("dashboard.widget") : null;
  if (n === "placeholders") {
    if (key && a.length === 2 && a[1] === "placeholders") return own("placeholder");
    if (key && a.length === 2 && a[1] === "items") return own("placeholder.item");
    if (key && a.length === 4 && a[1] === "placeholders" && a[3] === "items") return { kind: "placeholder.item", name: l.key };
    return null;
  }
  if (key && a.length === 2 && a[1] === "definitions") return own("process");
  if (key && a.length === 2 && a[1] === "triggers") return { kind: "process", name: l.key };
  const lst = a[1] === "definitions" ? listed(l, a) : null;
  const it = lst && lst.depth === 3 && lst.key === "exclude_definitions" ? hit(lst.items, pos) : null;
  return it ? { kind: "process", name: it.text } : null;
}

// What the generic YAML reading gets wrong in Oro config files, after everything else:
//   Class:                  a top-level class key (website_search.yml, cache_metadata.yml) is a class
//   '@@Bundle/x.html.twig'  the escaped @ of placeholders.yml
//   '@service->method()', '@service::method', '@Class'   the service, its method, or the class
function lateTarget(lang, text, pos, file, index, base) {
  if (lang !== "yaml" || !base) return null;
  const n = oroName(file);
  if (!n) return null;
  const cls = base.kind === "routeKey" && php.isClassName(base.id) ? php.normalize(base.id) : base.kind === "class" ? base.name : null;
  if (cls) {
    const search = (n === "search" || n === "website_search") && known(index, "search.entity", cls);
    return search || base.kind === "routeKey" ? { kind: "class", name: cls, search: search || undefined } : null;
  }
  if (base.kind === "template") return base.name.startsWith("@@") ? { kind: "template", name: base.name.slice(1) } : null;
  if (base.kind !== "service") return null;
  const re = /@([\w.\\\-]+?)(->|::)(\w+)/g;
  let m;
  while ((m = re.exec(lineAt(text, pos)))) {
    const id = m[1].replace(/\\\\/g, "\\"), c = php.isClassName(id) && !index.service(id).length ? php.normalize(id) : null;
    const s = m.index + 1, mcol = s + m[1].length + m[2].length;
    if (pos.character >= s && pos.character <= s + m[1].length) return c ? { kind: "class", name: c } : { kind: "service", id };
    if (pos.character >= mcol && pos.character <= mcol + m[3].length) return c ? { kind: "method", cls: c, name: m[3] } : { kind: "method", service: id, name: m[3] };
  }
  if (php.isClassName(base.id)) return index.service(base.id).length ? null : { kind: "class", name: php.normalize(base.id) };
  // A class among the arguments: '@filter->isInstanceOf($entity$, App\Entity\Page)'.
  const c = hit(scan(/([A-Za-z_]\w*(?:\\{1,2}[A-Za-z_]\w*)+)/g, lineAt(text, pos)), pos);
  return c ? { kind: "class", name: php.normalize(c.text) } : null;
}

// ---- lookups ----
const mine = (t) => !!(t && LABEL[t.kind]);
const searchClass = (t) => !!(t && t.kind === "class" && t.search);

function definitions(index, t) {
  return mine(t) ? index.platformDefs(t.kind, t.name) : null;
}

// Definitions and uses, each place once; for an entity of search.yml, its search configs.
async function references(index, t) {
  if (searchClass(t)) return index.platformDefs("search.entity", t.name);
  if (!mine(t)) return null;
  const u = await index.usages();
  return uniq(index.platformDefs(t.kind, t.name).concat(index.platformDefs(t.kind + ".ref", t.name),
    u.list.filter((x) => x.type === t.kind && x.id === t.name)));
}

const names = (list) => [...new Set(list)].sort().map((x) => "`" + x + "`").join(", ");

function hover(index, t) {
  if (searchClass(t)) {
    const f = index.autoload.file(t.name);
    const lines = ["**class** `" + t.name + "`" + (f ? " — `" + rel(index, f) + "`" : "")];
    for (const d of index.classes.get(t.name) || []) if (d.id !== t.name) lines.push("- service `" + d.id + "` in `" + rel(index, d.file) + ":" + (d.line + 1) + "`");
    for (const d of index.platformDefs("search.entity", t.name)) {
      lines.push("- " + (d.source === "search" ? "search" : "website search") + (d.alias ? " alias `" + d.alias + "`" : "") + " in `" + rel(index, d.file) + ":" + (d.line + 1) + "`");
    }
    return lines.join("\n");
  }
  if (!mine(t)) return null;
  const defs = index.platformDefs(t.kind, t.name);
  if (!defs.length) return null;
  const lines = ["**" + LABEL[t.kind] + "** `" + t.name + "`"];
  for (const d of defs) lines.push("- `" + rel(index, d.file) + ":" + (d.line + 1) + "`" + (d.info ? " (" + d.info + ")" : ""));
  if (t.kind === "placeholder") {
    const items = all(index, "placeholder.item.ref").filter((d) => d.placeholder === t.name).map((d) => d.name);
    if (items.length) lines.push("", "Items: " + names(items));
  } else if (t.kind === "placeholder.item") {
    const inp = index.platformDefs("placeholder.item.ref", t.name).filter((d) => d.placeholder).map((d) => d.placeholder);
    if (inp.length) lines.push("", "In placeholders: " + names(inp));
  }
  return lines.join("\n");
}

module.exports = { indexFile, usages, target, lateTarget, definitions, references, hover,
  oroName, rel, read, listed, def, ref, onKey, hit, lineAt, scan, scanText, uniq, known, has, all, NAME };
