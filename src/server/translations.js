// Oro translations: the keys of every bundle's Resources/translations/<domain>.<locale>.yml and
// of the project's translations/ folder, the strings that use them, and the lookups and hover
// that follow from that.
// Platform kinds: "trans" (a key: {name, value, locale, domain}) and "trans.jsdomain" (a domain
// oro_translation.js_translation.domains lists).
//
// Keys nest and join with dots, as Symfony reads them, in any mix:
//   oro: { user: { label: X } }, oro.user.label: X, oro: { user.label: X } are all oro.user.label.
//
// A key is looked up in the domains its place uses (see domainsOf); when those have none, in all.
"use strict";
const fs = require("fs");
const path = require("path");
const yaml = require("./yaml");
const { scalarAt } = require("./cursor");
const js = require("./js");
const { MAX_LINE } = require("./files");

const posix = (f) => f.split(path.sep).join("/");
const FILE = /\/translations\/([\w-]+)(?:\+intl-icu)?\.([A-Za-z]{2,3}(?:[_-][A-Za-z0-9]+)*)\.ya?ml$/;
const JS_DEFAULT = ["jsmessages", "validators"]; // TranslationBundle's Configuration: js_translation.domains
// Translation keys in strings have dots: word characters, dots and hyphens, a dot inside, a
// word character at each end. Checked in steps: as one pattern it ran for seconds on long strings.
const isKey = (s) => s.length <= 300 && s.includes(".") && /^[\w][\w.\-]*$/.test(s) && /[\w]$/.test(s);
const KEY = { test: isKey };

// {domain, locale} of a translations file, or null.
function fileInfo(file) {
  const m = FILE.exec(posix(file));
  return m ? { domain: m[1], locale: m[2] } : null;
}

// Every bundle's Resources/translations/*.yml and the project's translations/*.yml.
function extraFiles(index, discovered) {
  const out = [];
  const dirs = [path.join(index.root, "translations")];
  for (const b of discovered.bundles || []) dirs.push(path.join(b.dir, "Resources/translations"));
  for (const dir of new Set(dirs)) {
    let ents;
    try { ents = fs.readdirSync(dir); } catch (e) { continue; }
    for (const n of ents) if (fileInfo(path.join(dir, n))) out.push(path.join(dir, n));
  }
  return out;
}

// The keys of a translations file's text: [{name, line, character, length, value}]; the place is
// the last segment of the key on the leaf's line.
function flatten(text) {
  const ls = yaml.lines(text);
  const src = text.split("\n");
  const out = [];
  const stack = []; // [{indent, prefix}]
  let skip = -1; // indent of a leaf whose text goes on below it
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    if (skip >= 0) { if (l.indent > skip) continue; skip = -1; }
    if (l.key === null || l.dash) continue;
    while (stack.length && stack[stack.length - 1].indent >= l.indent) stack.pop();
    const name = (stack.length ? stack[stack.length - 1].prefix + "." : "") + l.key;
    let value = l.value;
    const next = ls[i + 1];
    if (!value) {
      // Keys below it; else a text that starts on the next line; else nothing.
      if (!next || next.indent <= l.indent || next.key !== null || next.dash) { stack.push({ indent: l.indent, prefix: name }); continue; }
    }
    if (/^[{[]/.test(value) || /^[&*!]/.test(value)) continue; // not a text
    if (/^[|>][-+0-9]*$/.test(value)) {
      // A block scalar: the lines below, deeper than the key.
      const part = [];
      for (let n = l.line + 1; n < src.length; n++) {
        const raw = src[n].replace(/\r$/, "");
        if (raw.trim() && raw.length - raw.trimStart().length <= l.indent) break;
        part.push(raw.trim());
      }
      value = part.join(value[0] === ">" ? " " : "\n").trim();
    } else {
      // A plain or quoted text may go on over deeper lines.
      const part = value ? [value] : [];
      for (let n = l.line + 1; n < src.length; n++) {
        const raw = src[n].replace(/\r$/, "");
        if (!raw.trim()) { if (!part.length) break; continue; }
        if (raw.length - raw.trimStart().length <= l.indent) break;
        const q = part.length ? part[0][0] : raw.trim()[0];
        const open = (q === "'" || q === '"') && !closed(part.join(" "), q);
        if (part.length && !open && (q === "'" || q === '"')) break;
        if (part.length && !open && /^(#|[^\s#'"][^#]*?:(\s|$))/.test(raw.trim())) break; // a key or a comment, not more text
        part.push(raw.trim());
      }
      skip = part.length > (value ? 1 : 0) ? l.indent : -1;
      value = yaml.unquote(part.join(" "));
    }
    const quoted = l.keyLen > l.key.length ? 1 : 0;
    const last = l.key.slice(l.key.lastIndexOf(".") + 1);
    out.push({ name, line: l.line, character: l.keyCol + l.keyLen - quoted - last.length, length: last.length, value });
  }
  return out;
}

// Whether a text that opens with the quote q also closes with it.
function closed(s, q) {
  const body = s.slice(1);
  const m = q === "'" ? /^(?:[^']|'')*'\s*$/.exec(body) : /^(?:[^"\\]|\\.)*"\s*$/.exec(body);
  return !!m;
}

function indexFile(index, file, text) {
  const info = fileInfo(file);
  if (info) return flatten(text).map((d) => Object.assign({ kind: "trans" }, d, info));
  // oro_translation: { js_translation: { domains: [...] } } of an app.yml or the project's config.
  if (!/js_translation\s*:/.test(text) || !/\.ya?ml$/.test(file)) return [];
  const ls = yaml.lines(text);
  const ancs = yaml.allAncestors(ls);
  const out = [];
  ls.forEach((l, i) => {
    const anc = ancs[i].join("/");
    const add = (v, col) => { const n = yaml.unquote(v); if (/^[\w-]+$/.test(n)) out.push({ kind: "trans.jsdomain", name: n, line: l.line, character: col, length: n.length }); };
    if (l.key === "domains" && anc === "oro_translation/js_translation" && l.value.startsWith("[")) {
      const end = l.value.lastIndexOf("]");
      for (const it of yaml.flowItems(l.value.slice(1, end < 0 ? undefined : end), l.valueCol + 1)) add(it.text, it.col);
    } else if (l.key === null && l.dash && l.value && anc === "oro_translation/js_translation/domains") add(l.value, l.valueCol);
  });
  return out;
}

const known = (index, name) => index.platformDefs("trans", name).length > 0;

// The domains JavaScript gets: the configured list, else TranslationBundle's default.
function jsDomains(index) {
  const m = index._platform && index._platform.get("trans.jsdomain");
  return m && m.size ? [...m.keys()] : JS_DEFAULT;
}

// ---- Where a string is: the domain its place translates in ----

// After a call's first argument: skips one more argument and returns the string that follows
// ("x" of `, {..}, 'x'`), or null. s starts right after the first argument.
function thirdArg(s) {
  let i = 0, depth = 0, q = null, commas = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === "\\") i++; else if (c === q) q = null; continue; }
    if (c === "'" || c === '"') {
      if (commas === 2 && depth === 0) { const m = /^(['"])([\w.+-]+)\1/.exec(s.slice(i)); return m ? m[2] : null; }
      q = c;
    } else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") { if (depth === 0) return null; depth--; } else if (c === "," && depth === 0) commas++;
    else if (commas === 2 && depth === 0 && !/\s/.test(c)) return null;
  }
  return null;
}

// The domains of a string at {start, end} (columns of its text) in a line of file.
function domainsOf(lang, text, line, lineNo, start, end, file, index) {
  if (lang === "javascript" || lang === "html") return "js";
  const after = line.slice(end + 1), before = line.slice(0, Math.max(start - 1, 0));
  const f = posix(file);
  if (lang === "twig") {
    const t = /^\s*\|\s*trans\s*\(/.exec(after);
    const given = t ? thirdArg("," + after.slice(t[0].length)) : null;
    if (given) return [given];
    const from = /\{%-?\s*trans\s[^%]*\bfrom\s+['"]([\w.+-]+)['"]/.exec(before);
    if (from) return [from[1]];
    // {% trans_default_domain 'x' %} above
    let dom = "messages";
    const re = /\{%-?\s*trans_default_domain\s+['"]([\w.+-]+)['"]/g;
    const head = text.split("\n").slice(0, lineNo + 1).join("\n");
    let m;
    while ((m = re.exec(head))) dom = m[1];
    return [dom];
  }
  if (lang === "php") {
    if (/(?:->|::)\s*trans\(\s*$/.test(before)) { const d = thirdArg(after); if (d) return [d]; }
    if (/(?:['"]\w*message\w*['"]\s*=>|\bmessage\w*:)\s*$/i.test(before) || /\bextends\s+\\?(?:[\w\\]*\\)?Constraint\b/.test(text) || /\/Validator\/Constraints?\//.test(f)) return ["validators"];
    return ["messages"];
  }
  if (lang === "yaml" || lang === "xml") {
    if (/\/config\/oro\/workflows(\/|\.ya?ml$)/.test(f) || /^workflows\s*:/m.test(text)) return ["workflows"];
    if (/\/validation(\/[^/]*)?\.(ya?ml|xml)$/.test(f) || /^\s*-?\s*message\w*\s*:/i.test(line)) return ["validators"];
  }
  void index;
  return ["messages"];
}

// ---- Cursor targets ----

// The key on the cursor's line of a translations file.
function inFile(index, file, text, pos) {
  for (const d of flatten(text)) if (d.line === pos.line) return { kind: "trans", name: d.name, useReferences: true };
  return null;
}

// A key of a choices: map (datagrid filter options, form options): Symfony's ChoiceType takes
// label => value, and the label is translated.
function choiceKey(text, pos, index) {
  const ls = yaml.lines(text);
  const i = ls.findIndex((l) => l.line === pos.line);
  const l = ls[i];
  if (!l || l.key === null || pos.character < l.keyCol || pos.character > l.keyCol + l.keyLen) return null;
  const anc = yaml.ancestors(ls, i);
  if (!anc.length || anc[anc.length - 1].key !== "choices" || !known(index, l.key)) return null;
  return { kind: "trans", name: l.key, domains: ["messages"] };
}

const CALL = /(?<![\w$.])(?:_\.)?__\(\s*$/;

function target(lang, text, pos, file, index, base) {
  if (lang === "javascript") {
    // The text alone decides (the index may still be building): __('x') and _.__('x').
    const s = js.stringAt(text, pos);
    return s && CALL.test(s.before) && KEY.test(s.text) ? { kind: "trans", name: s.text, domains: "js" } : null;
  }
  if (lang === "yaml" && fileInfo(file)) return inFile(index, file, text, pos);
  if (lang === "xml" && !base) return null;
  if (lang === "yaml") { const c = choiceKey(text, pos, index); if (c) return c; }
  if (base && !(base.kind === "maybeService" && !index.service(base.id).length && !index.param(base.id).length && !index.route(base.id).length)) return null;
  const line = (text.split("\n")[pos.line] || "").replace(/\r$/, "");
  if (line.length > MAX_LINE) return null;
  let name = null, start = 0, end = 0;
  if (base) {
    name = base.id;
    const sc = scalarAt(line, pos.character, lang === "yaml");
    if (sc) { start = sc.start; end = sc.start + sc.text.length; }
    // A YAML key is a name of the config, not a text.
    if (lang === "yaml" && sc && !sc.quoted && /^\s*:(\s|$)/.test(line.slice(end))) return null;
  } else {
    const sc = scalarAt(line, pos.character, false);
    if (sc && sc.quoted) { name = sc.text; start = sc.start; end = sc.start + sc.text.length; } else if (lang === "twig") {
      // {% trans %}key{% endtrans %}
      const re = /\{%-?\s*trans\b[^%]*%\}\s*([^{%]+?)\s*\{%-?\s*endtrans/g;
      let m;
      while ((m = re.exec(line))) {
        const a = m.index + m[0].indexOf(m[1], m[0].indexOf("%}"));
        if (pos.character >= a && pos.character <= a + m[1].length) { name = m[1]; start = a; end = a + m[1].length; }
      }
    }
  }
  if (!name || !known(index, name)) return null;
  return { kind: "trans", name, domains: domainsOf(lang, text, line, pos.line, start, end, file, index) };
}

const isTrans = (t) => t && t.kind === "trans";

// The definitions of a key for a target: those of its domains when there are any, else all;
// the en ones first, then by locale, domain and file.
function defsOf(index, t) {
  const all = index.platformDefs("trans", t.name);
  const want = t.domains === "js" ? jsDomains(index) : t.domains;
  const mine = want ? all.filter((d) => want.includes(d.domain)) : [];
  const rank = (d) => (d.locale === "en" ? 0 : 1);
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return (mine.length ? mine : all).slice().sort((a, b) => rank(a) - rank(b) || cmp(a.locale, b.locale) || cmp(a.domain, b.domain) || cmp(a.file, b.file));
}

function definitions(index, t) {
  return isTrans(t) ? defsOf(index, t) : null;
}

// Files of JavaScript: a bundle's public scripts and underscore templates.
const PUBLIC = /\/Resources\/public\/(?!lib\/).*\.(js|html)$/;
function usageFile(file) { const f = posix(file); return PUBLIC.test(f) && !/\.min\.js$/.test(f) && !f.includes("/node_modules/"); }
function usageDirs(index) { return (index.bundles || []).map((b) => path.join(b.dir, "Resources/public")); }

// Known keys in the strings of a file of the usage scan.
function usages(index, text, file) {
  if (!index._platform || !index._platform.has("trans") || fileInfo(file)) return [];
  const out = [];
  const lines = text.split("\n");
  const re = /(['"])([\w][\w.\-]*)\1/g;
  for (let line = 0; line < lines.length; line++) {
    const l = lines[line];
    if (l.length > MAX_LINE || l.indexOf(".") < 0 || l.indexOf("'") < 0 && l.indexOf('"') < 0) continue; // a longer line is minified
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(l))) if (isKey(m[2]) && known(index, m[2])) out.push({ type: "trans", id: m[2], line, character: m.index + 1, length: m[2].length });
  }
  return out;
}

// Known keys in the values of an indexed config file (YAML, XML), where a key stands bare:
// label: oro.user.label. Part of the usage scan (platform.usageIndexed).
function configUses(index, text, file) {
  if (!index._platform || !index._platform.has("trans") || fileInfo(file)) return [];
  const out = [];
  const lines = text.split("\n");
  const re = /[\w][\w.\-]*/g;
  for (let line = 0; line < lines.length; line++) {
    const l = lines[line];
    if (l.length > MAX_LINE || l.indexOf(".") < 0 || /^\s*#/.test(l)) continue;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(l))) {
      const name = m[0].replace(/\.+$/, ""); // a key that ends a sentence
      if (!name.includes(".") || /[.\-]/.test(l[m.index - 1] || "") || !known(index, name)) continue;
      out.push({ type: "trans", id: name, line, character: m.index, length: name.length });
    }
  }
  return out;
}

// The definitions in every domain and locale, then the uses: strings of templates, PHP and
// JavaScript (the usage scan) and the values of the indexed config files.
async function references(index, t) {
  if (!isTrans(t)) return null;
  // The usage scan holds both kinds of uses per file: no file is read for a request.
  const out = defsOf(index, { name: t.name }).concat((await index.usages()).of("trans", t.name));
  const seen = new Set();
  return out.filter((p) => { const k = p.file + ":" + p.line + ":" + p.character; return !seen.has(k) && seen.add(k); });
}

const short = (s, n) => { s = String(s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

function hover(index, t) {
  if (!isTrans(t)) return null;
  const defs = defsOf(index, t);
  if (!defs.length) return null;
  const rel = (f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r; };
  const lines = ["**translation** `" + t.name + "`"];
  for (const d of defs.slice(0, 12)) {
    lines.push("- `" + d.locale + "` " + d.domain + ": " + (d.value ? "“" + short(d.value, d.locale === "en" ? 300 : 100).replace(/([\\`*_<>[\]])/g, "\\$1") + "”" : "(empty)")
      + " — `" + rel(d.file) + ":" + (d.line + 1) + "`");
  }
  if (defs.length > 12) lines.push("- … " + (defs.length - 12) + " more");
  return lines.join("\n");
}

// translations.json for the Go to Oro Definition command: [[file, locale, domain, [[key, line, value]]]].
function list(index) {
  const by = new Map();
  for (const [name, defs] of (index._platform && index._platform.get("trans")) || []) {
    for (const d of defs) {
      if (!by.has(d.file)) by.set(d.file, [path.relative(index.root, d.file).split(path.sep).join("/"), d.locale, d.domain, []]);
      by.get(d.file)[3].push([name, d.line, short(d.value, 80)]);
    }
  }
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const out = [...by.values()].sort((a, b) => (a[1] === "en" ? 0 : 1) - (b[1] === "en" ? 0 : 1) || cmp(a[1], b[1]) || cmp(a[0], b[0]));
  for (const f of out) f[3].sort((a, b) => a[1] - b[1]);
  return out;
}

module.exports = { extraFiles, indexFile, usageFile, usageDirs, usages, configUses, isKey, target, definitions, references, hover, list,
  flatten, fileInfo, jsDomains, thirdArg, domainsOf };
