// Oro storefront layouts: layout update files (Resources/views/layouts/<theme>/**.yml
// and templates/layouts/<theme>/), their imports, block ids, block types and
// block themes, the themes (theme.yml) and Twig block themes; plus the cursor
// targets of frontend assets (assets.js).
// The layout files are read on first use, not when the index is built.
// Platform kind: "layout.block_type" (a service tagged layout.block_type).
// Targets: layout.block, layout.block_type, layout.import, layout.theme, oro.file.
"use strict";
const fs = require("fs");
const path = require("path");
const { MAX_SIZE } = require("./files");
const yaml = require("./yaml");
const php = require("./php");
const assets = require("./assets");
const { scalarAt } = require("./cursor");

const posix = (f) => f.split(path.sep).join("/");
const IN_THEME = /\/(?:Resources\/views|templates)\/layouts\/([^/]+)\/(.+)$/;
const ID_KEYS = new Set(["id", "parentId", "siblingId"]);
const THEME_ACTIONS = new Set(["@setBlockTheme", "@setFormTheme"]);
const ID = /^[\w][\w.:\-]*$/;
const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
const rel = (index, f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r; };

// Where a file sits in a theme: {theme, rel, imp (the import it belongs to), update (a layout update file)}.
function place(file) {
  const m = IN_THEME.exec(posix(file));
  if (!m) return null;
  const imp = /^imports\/([^/]+)\//.exec(m[2]);
  return { theme: m[1], rel: m[2], imp: imp ? imp[1] : null,
    update: /\.ya?ml$/.test(m[2]) && m[2] !== "theme.yml" && !m[2].startsWith("config/") };
}

// A scalar value with its position: {name, character, length}, or null.
function scalar(value, col) {
  if (!value || /^[{\[|>&*~]/.test(value)) return null;
  const q = /^['"]/.test(value) ? 1 : 0;
  const name = yaml.unquote(value);
  return name ? { name, character: col + q, length: name.length } : null;
}
const keyOf = (l) => ({ name: l.key, character: l.keyCol + (l.keyLen > l.key.length ? 1 : 0), length: l.key.length });

// Entries of a layout update file: {t, name, line, character, length}, t one of
// add (a block is added), ref (a block id is used), import, type (a block type), theme (a block theme).
function parseLayout(text) {
  const out = [];
  if (!/^layout\s*:/m.test(text)) return out;
  const ls = yaml.lines(text);
  const ancs = yaml.allAncestors(ls);
  const put = (t, l, s, more) => { if (s) { const e = Object.assign({ t, line: l.line }, s, more); out.push(e); return e; } return null; };
  const block = (l, s, def) => (s && ID.test(s.name) ? put(def ? "add" : "ref", l, s) : null);
  const themes = (l, value, col) => {
    if (value.startsWith("[")) {
      for (const it of yaml.flowItems(value.slice(1, value.lastIndexOf("]") < 0 ? undefined : value.lastIndexOf("]")), col + 1)) put("theme", l, scalar(it.text, it.col));
    } else put("theme", l, scalar(value, col));
  };
  // The keys of an action written as an inline map or one key per line.
  const actionKey = (l, action, key, value, col, last) => {
    if (ID_KEYS.has(key)) {
      const def = action === "@add" && key === "id";
      return (block(l, scalar(value, col), def) && def && out[out.length - 1]) || last;
    }
    if (key === "blockType") { const s = scalar(value, col); put("type", l, s); if (s && last) last.blockType = s.name; }
    if (key === "themes" && THEME_ACTIONS.has(action)) themes(l, value, col);
    return last;
  };
  let imp = null, last = null;
  ls.forEach((l, i) => {
    const anc = ancs[i];
    if (anc[0] !== "layout") return;
    if (anc[1] === "imports") {
      if (anc.length !== 2) return;
      if (l.dash || !imp) imp = {}; // a new item
      const set = (key, value, col) => {
        const s = scalar(value, col);
        if (!s) return;
        if (key === "id") out.push(Object.assign(imp, { t: "import", line: l.line }, s));
        else if (key === "namespace" || key === "root") { imp[key] = s.name; if (key === "root") block(l, s, false); }
      };
      if (l.key !== null) set(l.key, l.value, l.valueCol);
      else if (l.value.startsWith("{")) { const m = yaml.inlineMap(l.value, l.valueCol); for (const k of Object.keys(m)) set(k, m[k].value.trim(), m[k].col); }
      else if (l.dash) set("id", l.value, l.valueCol);
      return;
    }
    if (anc[1] !== "actions") return;
    const action = anc[2];
    if (anc.length === 2) {
      if (l.key === null || l.key[0] !== "@") return;
      last = null;
      const m = yaml.inlineMap(l.value, l.valueCol);
      for (const k of Object.keys(m)) last = actionKey(l, l.key, k, m[k].value.trim(), m[k].col, last);
      return;
    }
    if (!action || action[0] !== "@") return;
    if (anc.length === 3 && l.key !== null) { last = actionKey(l, action, l.key, l.value, l.valueCol, last); return; }
    if (THEME_ACTIONS.has(action) && anc[3] === "themes" && anc.length === 4 && l.key === null && l.dash) { put("theme", l, scalar(l.value, l.valueCol)); return; }
    if (action !== "@addTree" || l.key === null) return;
    if (anc[3] === "items") {
      if (anc.length === 4) {
        last = block(l, keyOf(l), true);
        const m = yaml.inlineMap(l.value, l.valueCol);
        if (m.blockType) actionKey(l, action, "blockType", m.blockType.value.trim(), m.blockType.col, last);
      } else if (anc.length === 5 && l.key === "blockType") actionKey(l, action, l.key, l.value, l.valueCol, last);
    } else if (anc[3] === "tree") block(l, keyOf(l), false);
  });
  return out;
}

// parent: of a theme.yml: {name, line, character, length} or null.
function themeParent(text) {
  const m = /^parent[ \t]*:[ \t]*(['"]?)([\w.\-]+)\1[ \t]*(?:#.*)?\r?$/m.exec(text);
  if (!m) return null;
  const line = text.slice(0, m.index).split("\n").length - 1;
  return { name: m[2], line, character: m[0].indexOf(m[2], 7), length: m[2].length };
}

// ---- the layout files of the project, read on first use ----
const scans = new WeakMap(); // index -> {at, files, ...}

function walk(dir, out, depth) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth > 0 && !(depth === 9 && e.name === "config")) walk(p, out, depth - 1); } else if (/\.ya?ml$/.test(e.name)) out.push(p);
  }
}

function readFile(index, f, old) {
  const open = index.open.get(f);
  if (open !== undefined) return old && old.src === open ? old : { src: open };
  let st;
  try { st = fs.statSync(f); } catch (e) { return null; }
  if (old && old.src === undefined && old.mtime === st.mtimeMs && old.size === st.size) return old;
  if (st.size > MAX_SIZE) return null; // as the index: skip huge files
  try { return { mtime: st.mtimeMs, size: st.size, text: fs.readFileSync(f, "utf8") }; } catch (e) { return null; }
}

function scan(index) {
  let s = scans.get(index);
  // The files are looked at again after a save (in any server: index.saves), a new index, and
  // once a minute for what changed outside the editor; a document's change is seen at once.
  if (s && s.saves === index.saves && Date.now() - s.at < 60000 && s.bundles === index.bundles) {
    let same = true;
    for (const [f, e] of s.files) if ((index.open.get(f) !== undefined || e.src !== undefined) && index.open.get(f) !== e.src) same = false;
    if (same) return s;
  }
  const roots = index.bundles.map((b) => path.join(b.dir, "Resources/views/layouts")).concat(path.join(index.root, "templates/layouts"));
  const found = [];
  for (const r of roots) {
    let themes;
    try { themes = fs.readdirSync(r, { withFileTypes: true }); } catch (e) { continue; }
    for (const t of themes) if (t.isDirectory() && t.name[0] !== ".") walk(path.join(r, t.name), found, 9);
  }
  const files = new Map();
  for (const f of found) {
    const p = place(f);
    if (!p || (!p.update && p.rel !== "theme.yml")) continue;
    const old = s && s.files.get(f);
    const e = readFile(index, f, old);
    if (!e) continue;
    if (e !== old) {
      const text = e.src !== undefined ? e.src : e.text;
      delete e.text;
      Object.assign(e, p, { file: f });
      if (p.update) e.entries = parseLayout(text); else e.parent = themeParent(text);
    }
    files.set(f, e);
  }
  s = { at: Date.now(), saves: index.saves, bundles: index.bundles, files, themes: new Map(), by: { add: new Map(), ref: new Map(), import: new Map(), type: new Map() },
    folders: new Map() };
  for (const e of files.values()) {
    if (!e.update) {
      if (!s.themes.has(e.theme)) s.themes.set(e.theme, { files: [], parents: [] });
      const t = s.themes.get(e.theme);
      t.files.push(e.file);
      if (e.parent && !t.parents.includes(e.parent.name)) t.parents.push(e.parent.name);
      continue;
    }
    if (e.imp) push(s.folders, e.theme + "/" + e.imp, e.file);
    for (const x of e.entries) if (s.by[x.t]) push(s.by[x.t], x.name, Object.assign({ file: e.file, theme: e.theme, imp: e.imp }, x));
  }
  scans.set(index, s);
  return s;
}

// A theme and its parents, nearest first.
function chain(s, theme) {
  const out = [theme];
  for (let i = 0; i < out.length && out.length < 20; i++) {
    for (const p of (s.themes.get(out[i]) || { parents: [] }).parents) if (!out.includes(p)) out.push(p);
  }
  return out;
}

// Where a block id used in a file of ctx ({theme, imp}) is added, in the theme and its parents.
// "__x" belongs to an import: an import with a namespace turns it into "<namespace>_x",
// one without into "x"; "__root" is the root the import statement gives.
function blockAdds(s, id, ctx) {
  const themes = chain(s, ctx.theme);
  const of = (m, name) => (m.get(name) || []).filter((e) => themes.includes(e.theme));
  if (id === "__root" && ctx.imp) return of(s.by.import, ctx.imp);
  let list = of(s.by.add, id);
  const pre = id.startsWith("__") ? "__" : ""; // an import imported by an import keeps the placeholder
  if (pre) {
    const same = list.filter((e) => e.imp === ctx.imp);
    if (same.length) return same;
  }
  if (list.length) return list;
  for (const [name, sts] of s.by.import) {
    for (const st of sts) {
      if (!st.namespace || !id.startsWith(pre + st.namespace + "_") || !themes.includes(st.theme)) continue;
      list = list.concat(of(s.by.add, "__" + id.slice(pre.length + st.namespace.length + 1)).filter((e) => e.imp === name));
    }
  }
  if (!list.length && !pre) list = of(s.by.add, "__" + id).filter((e) => e.imp);
  return [...new Set(list)];
}

// Uses of a block id in the themes that share it with ctx's theme.
function blockRefs(s, id, ctx) {
  const mine = chain(s, ctx.theme);
  const near = (e) => mine.includes(e.theme) || chain(s, e.theme).includes(ctx.theme);
  return (s.by.ref.get(id) || []).filter((e) => near(e) && (!id.startsWith("__") || e.imp === ctx.imp));
}

// The layout update files of an import, one list per folder: the theme and its parents, else any theme.
function importFolders(s, id, theme) {
  const out = [];
  const add = (t) => {
    const dirs = new Map();
    for (const f of s.folders.get(t + "/" + id) || []) push(dirs, path.dirname(f), f);
    for (const fs of dirs.values()) out.push(fs.sort());
  };
  chain(s, theme).forEach(add);
  if (!out.length) for (const t of s.themes.keys()) add(t);
  if (!out.length) for (const k of s.folders.keys()) if (k.endsWith("/" + id) && !s.themes.has(k.slice(0, -id.length - 1))) add(k.slice(0, -id.length - 1));
  return out;
}

// ---- block types: services tagged layout.block_type ----
function indexFile(index, file, text) {
  if (!/\.ya?ml$/.test(file) || !text.includes("layout.block_type") || !/^services\s*:/m.test(text)) return [];
  const ls = yaml.lines(text);
  const ancs = yaml.allAncestors(ls);
  const out = [];
  let svc = null, tagged = false;
  ls.forEach((l, i) => {
    const anc = ancs[i];
    if (anc[0] !== "services") return;
    if (anc.length === 1) { svc = l.key !== null && !l.dash ? { line: l.line, character: l.keyCol, length: l.keyLen, service: l.key } : null; return; }
    if (!svc) return;
    if (anc.length === 2 && l.key === "class" && l.value) svc.cls = php.normalize(yaml.unquote(l.value));
    if (anc[2] !== "tags" && !(anc.length === 2 && l.key === "tags")) return;
    const v = l.key === null || l.key === "tags" ? l.value : l.key + ": " + l.value;
    if (l.dash || l.key === "tags") tagged = false;
    if (/\bname\s*:\s*['"]?layout\.block_type['"]?\s*(?:[,}]|$)/.test(v)) tagged = true;
    const a = /\balias\s*:\s*['"]?([\w.\-]+)/.exec(v);
    if (a && (tagged || /layout\.block_type['"]?\s*[,}]/.test(v))) { out.push(Object.assign(svc, { kind: "layout.block_type", name: a[1] })); svc = Object.assign({}, svc); }
  });
  return out;
}

// ---- cursor targets ----
const inside = (e, pos) => pos.line === e.line && pos.character >= e.character && pos.character <= e.character + e.length;

// The innermost quoted string around col: HTML attributes quote Twig code too.
function stringAt(line, col) {
  let best = null;
  for (const re of [/'((?:[^'\\]|\\.)*)'/g, /"((?:[^"\\]|\\.)*)"/g]) {
    let m;
    while ((m = re.exec(line))) if (col > m.index && col < m.index + m[0].length && (!best || m[0].length < best[0].length)) best = m;
  }
  return best ? best[1] : null;
}

const fileTargetOf = (name, f) => (f ? { kind: "oro.file", name, files: [f] } : null);

// Strings whose place says what they are: layout update files, theme.yml,
// jsmodules.yml and the block names of layout templates.
function fileTarget(lang, text, pos, file, index) {
  const line = (text.split("\n")[pos.line] || "").replace(/\r$/, "");
  if (lang === "twig") {
    const p = place(file);
    const m = p && /\{%-?\s*block\s+(\w+)/.exec(line);
    const at = m ? m.index + m[0].length - m[1].length : -1;
    if (!m || pos.character < at || pos.character > at + m[1].length) return null;
    if (!m[1].endsWith("_widget")) return null;
    const name = m[1].slice(0, -7);
    if (name[0] !== "_") return index.platformDefs("layout.block_type", name).length ? { kind: "layout.block_type", name } : null;
    // _<id>_widget, or __<import>__<id>_widget for the block __<id> of an import.
    if (name.startsWith("__")) {
      const s = scan(index);
      for (let i = name.indexOf("__", 2); i > 0; i = name.indexOf("__", i + 1)) {
        const t = { kind: "layout.block", name: name.slice(i), theme: p.theme, imp: name.slice(2, i) };
        if (blockAdds(s, t.name, t).some((e) => e.imp === t.imp)) return t;
      }
      const i = name.indexOf("__", 2);
      return i > 0 ? { kind: "layout.block", name: name.slice(i), theme: p.theme, imp: name.slice(2, i) } : null;
    }
    return { kind: "layout.block", name: name.slice(1), theme: p.theme, imp: p.imp };
  }
  if (lang !== "yaml") return null;
  if (assets.isJsmodulesFile(file)) {
    const sc = scalarAt(line, pos.character, true);
    return sc ? fileTargetOf(sc.text, assets.moduleFile(index, sc.text)) : null;
  }
  const p = place(file);
  if (!p) return null;
  if (p.rel === "theme.yml") {
    const t = themeParent(text);
    return t && inside(t, pos) ? { kind: "layout.theme", name: t.name } : null;
  }
  if (!p.update) return null;
  const e = parseLayout(text).find((x) => inside(x, pos));
  if (!e) return null;
  if (e.t === "import") return { kind: "layout.import", name: e.name, theme: p.theme };
  if (e.t === "type") return { kind: "layout.block_type", name: e.name };
  if (e.t === "theme") {
    // As Oro does: a name without ":" , "@" or a leading "/" is relative to the layout file.
    if (/^[@/]|:/.test(e.name)) return null;
    const f = path.resolve(path.dirname(file), e.name);
    const inside = f.startsWith(index.root + path.sep);
    return fileTargetOf(e.name, inside && fs.existsSync(f) ? f : null);
  }
  return { kind: "layout.block", name: e.name, theme: p.theme, imp: p.imp, useReferences: e.t === "add" };
}

// Public files of bundles, @XBundle/ paths and JS modules in any YAML or Twig
// string that nothing else claims.
function stringTarget(lang, text, pos, file, index, base) {
  if (lang !== "yaml" && lang !== "twig") return null;
  if (base) {
    if (base.kind === "template") { if (index.templates(base.name).length) return null; } else if (base.kind !== "maybeService"
      || index.service(base.id).length || index.param(base.id).length || index.route(base.id).length) return null;
  }
  const line = (text.split("\n")[pos.line] || "").replace(/\r$/, "");
  const sc = lang === "yaml" ? scalarAt(line, pos.character, true) : null;
  const s = lang === "yaml" ? sc && sc.text : stringAt(line, pos.character);
  if (!s || !s.includes("/") || /\s/.test(s)) return null;
  return fileTargetOf(s, assets.fileOf(index, s, file));
}

// ---- lookups ----
const KINDS = new Set(["layout.block", "layout.block_type", "layout.import", "layout.theme", "oro.file"]);
const top = (f) => ({ file: f, line: 0, character: 0 });

function typeDefs(index, name) {
  return index.platformDefs("layout.block_type", name).map((d) => {
    const l = d.cls && index.autoload.locate(d.cls);
    return l ? { file: l.file, line: l.line, character: l.character, length: l.length } : d;
  });
}

function definitions(index, t) {
  if (!t || !KINDS.has(t.kind)) return null;
  if (t.kind === "oro.file") return t.files.map(top);
  if (t.kind === "layout.block_type") return typeDefs(index, t.name);
  const s = scan(index);
  if (t.kind === "layout.block") return blockAdds(s, t.name, t);
  if (t.kind === "layout.import") return importFolders(s, t.name, t.theme).map((fs) => top(fs[0]));
  return ((s.themes.get(t.name) || {}).files || []).map(top);
}

async function references(index, t) {
  if (!t || !KINDS.has(t.kind) || t.kind === "oro.file") return null;
  const s = scan(index);
  if (t.kind === "layout.block") return blockAdds(s, t.name, t).concat(blockRefs(s, t.name, t));
  if (t.kind === "layout.block_type") return index.platformDefs("layout.block_type", t.name).concat(s.by.type.get(t.name) || []);
  if (t.kind === "layout.import") return [].concat(...importFolders(s, t.name, t.theme)).map(top).concat(s.by.import.get(t.name) || []);
  const out = ((s.themes.get(t.name) || {}).files || []).map(top);
  for (const e of s.files.values()) if (e.parent && e.parent.name === t.name) out.push(Object.assign({ file: e.file }, e.parent));
  return out;
}

function hover(index, t) {
  if (!t || !KINDS.has(t.kind)) return null;
  const at = (d) => "`" + rel(index, d.file) + ":" + (d.line + 1) + "`";
  if (t.kind === "oro.file") return "**file** `" + t.name + "`\n" + t.files.map((f) => "- `" + rel(index, f) + "`").join("\n");
  if (t.kind === "layout.block_type") {
    const defs = index.platformDefs("layout.block_type", t.name);
    if (!defs.length) return null;
    return ["**layout block type** `" + t.name + "`"].concat(defs.map((d) => {
      const c = d.cls || index.classOf(d.service);
      return "- service `" + d.service + "`" + (c ? " → `" + c + "`" : "") + " in " + at(d);
    })).join("\n");
  }
  const s = scan(index);
  if (t.kind === "layout.block") {
    const adds = blockAdds(s, t.name, t);
    if (!adds.length) return "**layout block** `" + t.name + "` (not added in theme `" + chain(s, t.theme).join("` → `") + "`)";
    return ["**layout block** `" + t.name + "`"].concat(adds.map((d) => (d.t === "import" ? "- root of import `" + d.name + "`"
      + (d.root ? ": `" + d.root + "`" : "") + " in " : "- added" + (d.name !== t.name ? " as `" + d.name + "`" : "")
      + (d.blockType ? " (`" + d.blockType + "`)" : "") + " in ") + at(d))).join("\n");
  }
  if (t.kind === "layout.import") {
    const dirs = importFolders(s, t.name, t.theme);
    if (!dirs.length) return "**layout import** `" + t.name + "` (not found)";
    return ["**layout import** `" + t.name + "`"].concat(dirs.map((fs) => "- `" + rel(index, path.dirname(fs[0])) + "/` ("
      + fs.map((f) => path.basename(f)).join(", ") + ")")).join("\n");
  }
  const th = s.themes.get(t.name);
  if (!th) return "**layout theme** `" + t.name + "` (not found)";
  const parents = chain(s, t.name).slice(1);
  return ["**layout theme** `" + t.name + "`"].concat(th.files.map((f) => "- `" + rel(index, f) + "`"),
    parents.length ? ["", "Parents: " + parents.map((p) => "`" + p + "`").join(" → ")] : []).join("\n");
}

module.exports = { indexFile, fileTarget, stringTarget, definitions, references, hover, parseLayout, scan, blockAdds, place };
