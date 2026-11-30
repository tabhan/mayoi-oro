// Twig: template names to files, extension functions/filters/tests, and
// what the cursor is on in a template.
"use strict";
const fs = require("fs");
const path = require("path");
const php = require("./php");
const yaml = require("./yaml");
const { lineStarts, positionAt } = require("./text");
const { readText, pacer, MAX_LINE } = require("./files");

const STR = "'((?:[^'\\\\]|\\\\.)*)'|\"((?:[^\"\\\\]|\\\\.)*)\"";
const unesc = (s) => s.replace(/\\(['"\\])/g, "$1");

function isTemplateName(s) { return /\.twig$/.test(s) && !/\s/.test(s); }

// Files a template name can load, the one Twig takes first:
// templates/bundles overrides, then the bundle's views; or templates/.
function templateFiles(index, name) {
  const root = index.root;
  const out = [];
  const add = (p) => { if (p && !out.includes(p) && isFile(p)) out.push(p); };
  let m = /^@(!?)([\w-]+)\/(.+)$/.exec(name);
  const legacy = /^(\w+Bundle):([^:]*):(.+)$/.exec(name);
  if (legacy) m = [null, "", legacy[1].replace(/Bundle$/, ""), (legacy[2] ? legacy[2] + "/" : "") + legacy[3]];
  if (m) {
    const ns = m[2], rest = m[3];
    for (const dir of (index.twigPaths || []).filter((p) => p.ns === ns).map((p) => p.dir)) add(path.join(dir, rest));
    const bundle = index.bundles.find((b) => b.name === ns + "Bundle" || b.name === ns);
    if (bundle) {
      if (!m[1]) {
        add(path.join(root, "templates/bundles", bundle.name, rest));
        add(path.join(root, "app/Resources", bundle.name, "views", rest));
      }
      add(path.join(bundle.dir, "Resources/views", rest));
      add(path.join(bundle.dir, "templates", rest));
      if (path.basename(bundle.dir) === "src") add(path.join(path.dirname(bundle.dir), "templates", rest));
    }
    return out;
  }
  for (const dir of (index.twigPaths || []).filter((p) => !p.ns).map((p) => p.dir)) add(path.join(dir, name));
  add(path.join(root, "templates", name));
  add(path.join(root, "app/Resources/views", name));
  return out;
}

function isFile(p) { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }

// The folders Twig loads templates from, with the prefix of their names:
// [{dir, prefix, override}]. templates/bundles/<Bundle>/ overrides the bundle's own folder.
function roots(index) {
  const root = index.root, out = [];
  for (const p of index.twigPaths || []) out.push({ dir: p.dir, prefix: p.ns ? "@" + p.ns + "/" : "" });
  for (const b of index.bundles || []) {
    const prefix = "@" + b.name.replace(/Bundle$/, "") + "/";
    out.push({ dir: path.join(root, "templates/bundles", b.name), prefix, override: true },
      { dir: path.join(root, "app/Resources", b.name, "views"), prefix, override: true },
      { dir: path.join(b.dir, "Resources/views"), prefix }, { dir: path.join(b.dir, "templates"), prefix });
    if (path.basename(b.dir) === "src") out.push({ dir: path.join(path.dirname(b.dir), "templates"), prefix });
  }
  out.push({ dir: path.join(root, "templates"), prefix: "" }, { dir: path.join(root, "app/Resources/views"), prefix: "" });
  return out;
}

// The names Twig loads a template file by: [{name, override}] (override: the file
// replaces a bundle's template of that name). Empty for a file outside the template folders.
function namesOf(index, file) {
  const out = [];
  const bundles = path.join(index.root, "templates/bundles") + path.sep;
  for (const r of roots(index)) {
    if (!file.startsWith(r.dir + path.sep)) continue;
    if (!r.prefix && !r.override && file.startsWith(bundles)) continue; // templates/bundles/X/ is @X, not bundles/X/...
    const name = r.prefix + file.slice(r.dir.length + 1).split(path.sep).join("/");
    if (!out.some((x) => x.name === name)) out.push({ name, override: !!r.override });
  }
  return out;
}

// Every template file with its name, for pickers: [[name, file relative to the project]],
// sorted; a template that is overridden is listed once per file, the one Twig loads first.
async function list(index) {
  const seen = new Set(), out = [];
  const bundles = path.join(index.root, "templates/bundles");
  const pause = pacer();
  const walk = async (dir, prefix, depth) => {
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; } // a slice of a few ms, then a pause
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth > 0 && e.name !== "node_modules" && p !== bundles) await walk(p, prefix + e.name + "/", depth - 1); }
      else if (e.name.endsWith(".twig") && !seen.has(p)) {
        seen.add(p);
        const r = path.relative(index.root, p);
        out.push([prefix + e.name, r.startsWith("..") ? p : r.split(path.sep).join("/")]);
      }
    }
    await pause();
  };
  for (const r of roots(index)) await walk(r.dir, r.prefix, 12);
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return out.map((x, i) => [x, i]).sort((a, b) => cmp(a[0][0], b[0][0]) || a[1] - b[1]).map((x) => x[0]);
}

// twig: paths: {dir: namespace} of the project's Twig config.
function twigPaths(root, files) {
  const out = [];
  for (const f of files) {
    if (!/\/(config|app\/config)\/(packages\/(\w+\/)?)?(twig|config)[^/]*\.ya?ml$/.test(f)) continue;
    const text = readText(f);
    if (text === null || !/^twig\s*:/m.test(text)) continue;
    const ls = yaml.lines(text);
    const ancs = yaml.allAncestors(ls);
    ls.forEach((l, i) => {
      const a = ancs[i].filter((k) => !/^when@/.test(k));
      if (l.key === null || a.length !== 2 || a[0] !== "twig" || a[1] !== "paths") return;
      const dir = l.key.replace(/%kernel\.project_dir%/g, root);
      out.push({ dir: path.resolve(root, dir), ns: yaml.unquote(l.value || "").replace(/^~$/, "") });
    });
  }
  return out;
}

// Twig functions, filters and tests a PHP file registers.
function extensions(text) {
  const defs = [];
  if (!/Twig(Function|Filter|Test)\b|AsTwig(Function|Filter|Test)\b/.test(text)) return defs;
  const st = lineStarts(text);
  const ctx = php.imports(text);
  const decl = /^[^\n*/#]*?\b(?:class|trait)\s+(\w+)/m.exec(text);
  const cls = decl ? (ctx.ns ? ctx.ns + "\\" : "") + decl[1] : null;
  const re = new RegExp("new\\s+\\\\?(?:Twig\\\\)?Twig(Function|Filter|Test)\\s*\\(\\s*(?:name\\s*:\\s*)?(?:" + STR + ")", "g");
  const q = (n) => (n === "self" || n === "static" ? cls : php.qualify(n, ctx));
  let m;
  while ((m = re.exec(text))) {
    m[4] = secondArg(text, re.lastIndex);
    const name = unesc(m[2] !== undefined ? m[2] : m[3]);
    const p = positionAt(st, m.index + m[0].indexOf(m[2] !== undefined ? m[2] : m[3], 4));
    const d = { type: "twig" + m[1], id: name, line: p.line, character: p.character, length: name.length };
    const cb = (m[4] || "").trim();
    let c;
    if ((c = /^\[\s*\$this\s*,\s*['"](\w+)['"]\s*\]$/.exec(cb))) Object.assign(d, { cls, method: c[1] });
    else if ((c = /^\$this->(\w+)\(\.\.\.\)$/.exec(cb))) Object.assign(d, { cls, method: c[1] });
    else if ((c = /^\[\s*([\w\\]+)::class\s*,\s*['"](\w+)['"]\s*\]$/.exec(cb))) Object.assign(d, { cls: q(c[1]), method: c[2] });
    else if ((c = /^['"]([\w\\]+)::(\w+)['"]$/.exec(cb))) Object.assign(d, { cls: php.normalize(c[1]), method: c[2] });
    else if ((c = /^([\w\\]+)::(\w+)\(\.\.\.\)$/.exec(cb))) Object.assign(d, { cls: q(c[1]), method: c[2] });
    else if ((c = /^['"]([\w\\]+)['"]$/.exec(cb))) d.func = c[1];
    defs.push(d);
  }
  // #[AsTwigFunction('name')] on a method.
  const ra = /(?:#\[|,)\s*\\?(?:Twig\\Attribute\\)?AsTwig(Function|Filter|Test)\s*\(\s*(?:name\s*:\s*)?(?:STRS)/g;
  const re2 = new RegExp(ra.source.replace("STRS", STR), "g");
  while ((m = re2.exec(text))) {
    const name = unesc(m[2] !== undefined ? m[2] : m[3]);
    const fn = /function\s+&?\s*(\w+)/.exec(text.slice(m.index));
    const p = positionAt(st, m.index + m[0].indexOf(m[2] !== undefined ? m[2] : m[3]));
    defs.push({ type: "twig" + m[1], id: name, line: p.line, character: p.character, length: name.length, cls, method: fn ? fn[1] : undefined });
  }
  return defs;
}

// The argument after the first one, from just after the first: up to the
// next comma or the closing parenthesis at the same depth.
function secondArg(text, i) {
  const c = /^\s*,/.exec(text.slice(i, i + 50));
  if (!c) return "";
  let depth = 0, q = null;
  const start = i + c[0].length;
  for (let j = start; j < text.length && j < start + 2000; j++) {
    const ch = text[j];
    if (q) { if (ch === "\\") j++; else if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"') q = ch;
    else if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) { if (depth === 0) return text.slice(start, j); depth--; }
    else if (ch === "," && depth === 0) return text.slice(start, j);
  }
  return "";
}

// Template names and route names a template or PHP file uses: [{type, id, line, character, length}].
// Strings are read per line and per quote kind, so that an apostrophe in
// text or a double-quoted HTML attribute around Twig code hides nothing.
function usages(text, twigFile) {
  const out = [];
  const seen = new Set();
  const lines = text.split("\n");
  for (let line = 0; line < lines.length; line++) {
    const l = lines[line];
    if (l.length > MAX_LINE || l.indexOf("'") < 0 && l.indexOf('"') < 0) continue; // a longer line is minified or data
    for (const re of [/'((?:[^'\\]|\\.)*)'/g, /"((?:[^"\\]|\\.)*)"/g]) {
      let m;
      while ((m = re.exec(l))) {
        const raw = m[1], s = unesc(raw);
        const character = m.index + 1;
        let type = null;
        if (isTemplateName(s)) type = "template";
        else if (twigFile && /\b(path|url)\(\s*$/.test(l.slice(Math.max(0, m.index - 12), m.index))) type = "route";
        if (!type || seen.has(line + ":" + character)) continue;
        seen.add(line + ":" + character);
        out.push({ type, id: s, line, character, length: raw.length });
      }
    }
  }
  return out;
}

const TAGS = new Set(["if", "else", "elseif", "endif", "for", "endfor", "in", "set", "endset", "block", "endblock", "extends",
  "embed", "endembed", "import", "from", "use", "macro", "endmacro", "with", "only", "ignore", "missing",
  "and", "or", "not", "is", "as", "apply", "endapply", "verbatim", "endverbatim", "do", "flush", "sandbox", "deprecated",
  "true", "false", "null", "none", "autoescape", "endautoescape", "guard", "endguard", "types", "trans", "endtrans"]);

// The first line of a template stands for the template itself, where the cursor is on
// nothing else there (the servers ask after everything else): {kind: "templateFile", file}.
function fileTarget(pos, file) {
  return file && pos.line === 0 ? { kind: "templateFile", file } : null;
}

// What the cursor is on in a Twig template.
function twigTarget(text, pos) {
  const line = (text.split("\n")[pos.line] || "").replace(/\r$/, "");
  const col = pos.character;
  // A string: a template, or a route in path()/url(). HTML attributes quote
  // Twig code too (href="{{ path('x') }}"): the innermost string wins.
  let best = null;
  for (const sre of [/'((?:[^'\\]|\\.)*)'/g, /"((?:[^"\\]|\\.)*)"/g]) {
    let m;
    while ((m = sre.exec(line))) {
      if (col < m.index || col > m.index + m[0].length) continue;
      if (!best || m[0].length < best[0].length) best = m;
    }
  }
  if (best) {
    const s = unesc(best[1]);
    if (isTemplateName(s)) return { kind: "template", name: s };
    if (/\b(path|url)\(\s*$/.test(line.slice(0, best.index))) return { kind: "route", id: s };
    if (!/\{\{|\{%/.test(best[1])) return null;
  }
  // A name: function( / |filter / is test.
  let a = col, b = col;
  while (a > 0 && /\w/.test(line[a - 1])) a--;
  while (b < line.length && /\w/.test(line[b])) b++;
  const name = line.slice(a, b);
  if (!name || /^\d/.test(name)) return null;
  const before = line.slice(0, a), after = line.slice(b);
  if (/\|\s*$/.test(before)) return { kind: "twigFilter", id: name };
  if (/\bis\s+(not\s+)?$/.test(before)) return { kind: "twigTest", id: name };
  if (/^\s*\(/.test(after) && !/\.\s*$/.test(before) && !TAGS.has(name)) return { kind: "twigFunction", id: name };
  return null;
}

module.exports = { templateFiles, twigPaths, extensions, usages, twigTarget, fileTarget, isTemplateName, namesOf, list };
