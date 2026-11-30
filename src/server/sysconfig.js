// Oro system configuration: the fields and groups of Resources/config/oro/system_configuration.yml,
// the settings a bundle's DependencyInjection/Configuration.php appends with SettingsBuilder
// (field "oro_x.y" is setting y of root oro_x), and the places that name a field.
//
// Platform kinds: "config.field", "config.group", "config.setting" (definitions), "config.ref" and
// "config.group.ref" (tree and api_tree entries here; toggle / configuration in features.yml).
// Targets: {kind: "config", name} (a field) and {kind: "config.group", name}.
//
// A field is named by: Twig oro_config_value('x'); PHP ->get('x') / ->set('x') / ->reset('x');
// and in YAML by any oro_x.y token that is a known field and no service, parameter or route.
"use strict";
const fs = require("fs");
const path = require("path");
const php = require("./php");
const { oroName, rel, read, listed, def, ref, onKey, hit, lineAt, scan, scanText, uniq, known, has, all } = require("./oroconfigs");

const CONFIGURATION = /[\\/]DependencyInjection[\\/]Configuration\.php$/;
const TWIG = /\boro_config_value\(\s*['"]([\w.]+)/g;
const PHP = /->(?:get|set|reset)\(\s*['"]([a-z]\w*\.[\w.]*\w)/g;
const TOKEN = /(?<![\w.%@\\\/-])([a-z][a-z0-9_]*\.[a-z0-9_.]*[a-z0-9_])(?![\w.%\\\/-])/g;
// A tag's name can equal a field's (name: oro_pricing.price_strategy): not a use of the field.
const TAG = /\b(name|tag)\s*:\s*['"]?$/;

const isField = (index, name) => known(index, "config.field", name) || known(index, "config.setting", name);
const free = (index, name) => !index.service(name).length && !index.param(name).length && !index.route(name).length;

// ---- DependencyInjection/Configuration.php ----
// Settings of SettingsBuilder::append($root, ['key' => [...], self::KEY => [...]]) as platform
// entries named root.key. The root is the name given to TreeBuilder; constants of the file resolve.
function settings(text) {
  const out = [];
  const consts = new Map();
  for (const m of text.matchAll(/\bconst\s+(?:[\w?\\]+\s+)?(\w+)\s*=\s*(['"])([^'"\n]*)\2/g)) consts.set(m[1], m[3]);
  const value = (e) => {
    const s = /^(['"])([^'"]*)\1$/.exec(e);
    if (s) return s[2];
    const c = /^\w+::(\w+)$/.exec(e);
    return c && consts.has(c[1]) ? consts.get(c[1]) : null;
  };
  const rm = /new\s+TreeBuilder\(\s*([^),]+)/.exec(text);
  const root = rm && value(rm[1].trim());
  if (!root) return out;
  const CALL = "SettingsBuilder::append(";
  for (let at = text.indexOf(CALL); at >= 0; at = text.indexOf(CALL, at + 1)) {
    // Keys end at "=>" on the level of the array that is the second argument.
    let depth = 1, q = null, seg = -1;
    for (let j = at + CALL.length; j < text.length && depth > 0; j++) {
      const c = text[j];
      if (q) { if (c === "\\") j++; else if (c === q) q = null; continue; }
      if (c === "'" || c === '"') q = c;
      else if (c === "/" && (text[j + 1] === "/" || text[j + 1] === "*")) {
        // A comment; one before a key is not part of the key.
        const lead = seg >= 0 && !text.slice(seg, j).trim();
        const end = text[j + 1] === "/" ? text.indexOf("\n", j) : text.indexOf("*/", j) + 1;
        j = end <= 0 ? text.length : end;
        if (lead) seg = j + 1;
      }
      else if (c === "(" || c === "[") { if (++depth === 2) seg = j + 1; }
      else if (c === ")" || c === "]") depth--;
      else if (c === "," && depth === 2) seg = j + 1;
      else if (c === "=" && text[j + 1] === ">" && depth === 2 && seg >= 0) {
        const raw = text.slice(seg, j), e = raw.trim(), name = value(e);
        const start = seg + raw.indexOf(e) + (/^['"]/.test(e) ? 1 : 0);
        if (name) out.push(Object.assign({ kind: "config.setting", name: root + "." + name }, php.posOf(text, start, /^['"]/.test(e) ? name.length : e.length)));
        seg = -1;
      }
    }
  }
  return out;
}

// Every bundle's DependencyInjection/Configuration.php is read for its settings.
function extraFiles(index, discovered) {
  const out = [];
  for (const b of discovered.bundles || []) {
    const f = path.join(b.dir, "DependencyInjection", "Configuration.php");
    if (fs.existsSync(f)) out.push(f);
  }
  return out;
}

// ---- system_configuration.yml ----
// The names a line of tree: holds: [{text, col, field}]. Group names are the keys below a tree's
// name and below children:; the items of a children list are fields (with a dot) or groups.
function treeNames(l, a) {
  if (l.key !== null && !l.dash && l.key !== "children" && (a.length === 3 || a[a.length - 1] === "children")) {
    return [{ text: l.key, col: l.keyCol + (l.keyLen > l.key.length ? 1 : 0), field: false }];
  }
  const lst = listed(l, a);
  return lst && lst.key === "children" ? lst.items.map((x) => Object.assign(x, { field: x.text.includes(".") })) : [];
}

function indexFile(index, file, text) {
  if (CONFIGURATION.test(file)) return text.indexOf("SettingsBuilder") < 0 ? [] : settings(text);
  if (oroName(file) !== "system_configuration" || !/^system_configuration\s*:/m.test(text)) return [];
  const { ls, ancs } = read(text);
  const out = [];
  let cur = null;
  ls.forEach((l, i) => {
    const a = ancs[i];
    if (a[0] !== "system_configuration") return;
    const key = l.key !== null && !l.dash;
    if (key && a.length === 2 && (a[1] === "fields" || a[1] === "groups")) {
      cur = def(a[1] === "fields" ? "config.field" : "config.group", l);
      out.push(cur);
    } else if (key && a.length === 3 && a[1] === "fields" && cur && a[2] === cur.name && l.key === "data_type" && l.value) cur.info = l.value;
    else if (a[1] === "tree" && a.length >= 3) for (const x of treeNames(l, a)) out.push(ref(x.field ? "config.ref" : "config.group.ref", x, l.line));
    else if (a[1] === "api_tree" && l.key !== null && l.key.includes(".")) out.push(def("config.ref", l));
  });
  return out;
}

// Uses in Twig, the project's PHP and layout YAML (the lazy scan); only known fields.
function usages(index, text, file) {
  if (!has(index, "config.field") && !has(index, "config.setting")) return [];
  let list;
  if (/\.twig$/.test(file)) list = scanText(text, /oro_config_value/, TWIG);
  else if (/\.php$/.test(file)) list = scanText(text, /->(?:get|set|reset)\(/, PHP);
  else if (/\.ya?ml$/.test(file)) list = scanText(text, /config/i, TOKEN);
  else return [];
  return list.filter((x) => isField(index, x.name) && free(index, x.name))
    .map((x) => ({ type: "config", id: x.name, line: x.line, character: x.character, length: x.length }));
}

// Field names in the YAML files of the index (service arguments, expressions, conditions): read
// on first use, once per state of the index.
let cache = null;
async function yamlUses(index) {
  if (cache && cache.gen === index._platform) return cache.map;
  const gen = index._platform, map = new Map();
  let n = 0;
  for (const file of [...index.files.keys()]) {
    if (!/\.ya?ml$/.test(file)) continue;
    const text = index.open.has(file) ? index.open.get(file) : await fs.promises.readFile(file, "utf8").catch(() => "");
    TOKEN.lastIndex = 0;
    let m;
    while ((m = TOKEN.exec(text))) {
      if (!isField(index, m[1]) || !free(index, m[1])) continue;
      const before = text.slice(text.lastIndexOf("\n", m.index) + 1, m.index);
      if (/^\s*#/.test(before) || TAG.test(before)) continue;
      if (!map.has(m[1])) map.set(m[1], []);
      map.get(m[1]).push(Object.assign({ file }, php.posOf(text, m.index, m[1].length)));
    }
    if (++n % 200 === 0) await new Promise((r) => setImmediate(r));
  }
  cache = { gen, map };
  return map;
}

// ---- cursor ----
// system_configuration.yml and Configuration.php, and the calls that take a field.
function target(lang, text, pos, file, index) {
  const field = (x) => (x && isField(index, x.text) && free(index, x.text) ? { kind: "config", name: x.text } : null);
  if (lang === "twig") return field(hit(scan(TWIG, lineAt(text, pos)), pos));
  if (lang === "php") {
    if (CONFIGURATION.test(file) && text.indexOf("SettingsBuilder") >= 0) {
      const s = settings(text).find((x) => x.line === pos.line && pos.character >= x.character && pos.character <= x.character + x.length);
      if (s) return { kind: "config", name: s.name, useReferences: true };
    }
    return field(hit(scan(PHP, lineAt(text, pos)), pos));
  }
  if (lang !== "yaml" || oroName(file) !== "system_configuration") return null;
  const { ls, ancs } = read(text);
  const idx = ls.findIndex((l) => l.line === pos.line);
  const l = ls[idx], a = ancs[idx];
  if (!l || a[0] !== "system_configuration") return null;
  const key = !l.dash && onKey(l, pos);
  if (key && a.length === 2 && a[1] === "fields") return { kind: "config", name: l.key, useReferences: true };
  if (key && a.length === 2 && a[1] === "groups") return { kind: "config.group", name: l.key, useReferences: true };
  if (a[1] === "tree" && a.length >= 3) {
    const x = hit(treeNames(l, a), pos);
    return x ? { kind: x.field && isField(index, x.text) ? "config" : "config.group", name: x.text } : null;
  }
  if (a[1] === "api_tree" && onKey(l, pos) && isField(index, l.key)) return { kind: "config", name: l.key };
  return null;
}

// Any other YAML: a token that is a known field, when nothing else claims the string.
function lateTarget(lang, text, pos, file, index, base) {
  if (lang !== "yaml" || (base && base.kind !== "maybeService" && base.kind !== "service")) return null;
  const line = lineAt(text, pos);
  const x = hit(scan(TOKEN, line), pos);
  if (!x || !isField(index, x.text) || !free(index, x.text) || TAG.test(line.slice(0, x.col))) return null;
  return { kind: "config", name: x.text };
}

// ---- lookups ----
const isConfig = (t) => !!(t && t.kind === "config");

// The field; a setting without a field goes to Configuration.php.
function definitions(index, t) {
  if (!isConfig(t)) return null;
  const f = index.platformDefs("config.field", t.name);
  return f.length ? f : index.platformDefs("config.setting", t.name);
}

async function references(index, t) {
  if (!isConfig(t)) return null;
  const u = await index.usages();
  const y = await yamlUses(index);
  return uniq(index.platformDefs("config.field", t.name).concat(index.platformDefs("config.setting", t.name),
    index.platformDefs("config.ref", t.name), y.get(t.name) || [], u.list.filter((x) => x.type === "config" && x.id === t.name)));
}

function hover(index, t) {
  if (!isConfig(t)) return null;
  const where = (d) => "`" + rel(index, d.file) + ":" + (d.line + 1) + "`";
  const fields = index.platformDefs("config.field", t.name), sets = index.platformDefs("config.setting", t.name);
  if (!fields.length && !sets.length) return null;
  const lines = ["**system configuration** `" + t.name + "`"];
  for (const d of fields) lines.push("- field in " + where(d) + (d.info ? " (" + d.info + ")" : ""));
  for (const d of sets) lines.push("- setting in " + where(d));
  for (const d of all(index, "feature")) if (d.toggle === t.name) lines.push("- toggles feature `" + d.name + "` in " + where(d));
  return lines.join("\n");
}

module.exports = { extraFiles, indexFile, usages, target, lateTarget, definitions, references, hover, settings };
