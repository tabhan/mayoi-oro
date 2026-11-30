// Routes, read statically: YAML, XML and PHP (RoutingConfigurator) routing
// files, and #[Route] attributes / @Route annotations on controllers.
// A route: {type: "route", id, path, methods, controller, line, character, length}.
// An import: {type: "routeImport", resource, prefix, namePrefix, line, ...}.
"use strict";
const yaml = require("./yaml");
const xml = require("./xml");
const php = require("./php");
const { lineStarts, positionAt } = require("./text");

const ROUTE_KEYS = ["path", "controller", "methods", "defaults", "resource", "prefix", "name_prefix", "type", "requirements", "host", "schemes", "condition", "options", "locale", "format", "utf8", "stateless", "alias"];

// Whether a YAML text is a routing file: a top-level key whose map has path or resource.
function yamlRoutes(text, file) {
  const ls = yaml.lines(text);
  const ancs = yaml.allAncestors(ls);
  const named = /rout/i.test(file || "");
  const routes = [], imports = [];
  let cur = null;
  const flush = () => {
    if (!cur) return;
    const d = cur;
    cur = null;
    if (d.resource !== undefined) {
      imports.push({ type: "routeImport", id: d.id, resource: d.resource, prefix: d.prefix || "", namePrefix: d.name_prefix || "",
        line: d.line, character: d.character, length: d.length, kind: d.type || "" });
    } else if (d.path !== undefined && (named || d.controller)) {
      routes.push({ type: "route", id: d.id, path: d.path, methods: d.methods || [], controller: d.controller || "",
        line: d.line, character: d.character, length: d.length });
    }
  };
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    let anc = ancs[i];
    if (anc.length && /^when@/.test(anc[0])) anc = anc.slice(1); // routes of one environment
    else if (l.key !== null && anc.length === 0 && /^when@/.test(l.key)) { flush(); continue; }
    if (l.key !== null && !l.dash && anc.length === 0) {
      flush();
      cur = { id: l.key, line: l.line, character: l.keyCol, length: l.keyLen };
      if (l.value.startsWith("{")) {
        const m = yaml.inlineMap(l.value, l.valueCol);
        for (const [k, v] of Object.entries(m)) set(cur, k, v.value.trim());
        if (m.defaults) {
          const dm = yaml.inlineMap(m.defaults.value.trim(), 0);
          if (dm._controller) cur.controller = cur.controller || yaml.unquote(dm._controller.value.trim());
        }
      } else if (l.value && !/^when@/.test(l.key)) { cur = null; }
      continue;
    }
    if (!cur || l.key === null) continue;
    if (anc.length === 1 && anc[0] === cur.id) {
      if (l.key === "defaults" && l.value.startsWith("{")) {
        const dm = yaml.inlineMap(l.value, 0);
        if (dm._controller) cur.controller = cur.controller || yaml.unquote(dm._controller.value.trim());
      } else if (l.key === "resource" && !l.value) cur.resource = cur.resource || "";
      else set(cur, l.key, l.value);
    } else if (anc.length === 2 && anc[0] === cur.id) {
      if (anc[1] === "defaults" && l.key === "_controller") cur.controller = yaml.unquote(l.value);
      if (anc[1] === "resource" && l.key === "path") cur.resource = yaml.unquote(l.value);
      if (anc[1] === "prefix" && !cur.prefix) cur.prefix = yaml.unquote(l.value); // localized prefixes: the first
      if (anc[1] === "path" && cur.path === undefined) cur.path = yaml.unquote(l.value); // localized paths: the first
    }
  }
  flush();
  return { routes, imports };
}

function set(d, k, raw) {
  if (!ROUTE_KEYS.includes(k)) return;
  const v = yaml.unquote(raw);
  if (k === "methods") d.methods = raw.startsWith("[") ? yaml.listOf(raw) : v.split("|").filter(Boolean);
  else if (k === "path" || k === "resource" || k === "prefix") {
    if (raw.startsWith("{")) { const first = Object.values(yaml.inlineMap(raw, 0))[0]; if (first) d[k] = yaml.unquote(first.value.trim()); } // localized: the first
    else if (raw) d[k] = v; // empty: a localized map follows
  }
  else d[k] = v;
}

function xmlRoutes(text) {
  const st = lineStarts(text);
  const at = (o, len) => Object.assign(positionAt(st, o), { length: len });
  const routes = [], imports = [];
  const all = xml.tags(text);
  for (let i = 0; i < all.length; i++) {
    const t = all[i];
    if (t.close) continue;
    const A = t.attrs;
    if (t.name === "route" && A.id) {
      const r = Object.assign({ type: "route", id: A.id.value, path: A.path ? A.path.value : "",
        methods: A.methods ? A.methods.value.split(/[|,\s]+/).filter(Boolean) : [], controller: A.controller ? A.controller.value : "" },
      at(A.id.offset, A.id.length));
      for (let j = i + 1; !t.selfClose && j < all.length && !(all[j].close && all[j].name === "route"); j++) {
        const c = all[j];
        if (c.name === "default" && c.attrs.key && c.attrs.key.value === "_controller" && c.textEnd) r.controller = r.controller || c.text;
        if (c.name === "path" && c.textEnd && !r.path) r.path = c.text;
      }
      routes.push(r);
    } else if (t.name === "import" && A.resource) {
      imports.push(Object.assign({ type: "routeImport", id: A.resource.value, resource: A.resource.value,
        prefix: A.prefix ? A.prefix.value : "", namePrefix: A["name-prefix"] ? A["name-prefix"].value : "", kind: A.type ? A.type.value : "" },
      at(A.resource.offset, A.resource.length)));
    }
  }
  return { routes, imports };
}

const STR = "'((?:[^'\\\\]|\\\\.)*)'|\"((?:[^\"\\\\]|\\\\.)*)\"";
const unesc = (s) => s.replace(/\\(['"\\])/g, "$1");

function phpRoutes(text) {
  const routes = [], imports = [];
  if (!/RoutingConfigurator/.test(text)) return { routes, imports };
  const ctx = php.imports(text);
  const st = lineStarts(text);
  const at = (o, len) => Object.assign(positionAt(st, o), { length: len });
  const re = new RegExp("->(add|import)\\(\\s*(?:" + STR + ")(?:\\s*,\\s*(?:" + STR + "))?", "g");
  let m;
  while ((m = re.exec(text))) {
    const a = m[2] !== undefined ? m[2] : m[3];
    const b = m[4] !== undefined ? m[4] : m[5];
    const tail = text.slice(re.lastIndex, (text.indexOf(";", re.lastIndex) + 1 || text.length + 1) - 1);
    const pos = at(m.index + m[0].indexOf(a, m[1].length + 2), a.length);
    if (m[1] === "add") {
      const r = Object.assign({ type: "route", id: unesc(a), path: b !== undefined ? unesc(b) : "", methods: [], controller: "" }, pos);
      const c = /->controller\(\s*(?:\[\s*([\w\\]+)::class\s*,\s*(?:STR_PLACE)\s*\]|([\w\\]+)::class|(?:STR_PLACE))/.source;
      const cm = new RegExp(c.replace(/STR_PLACE/g, STR)).exec(tail);
      if (cm) {
        if (cm[1]) r.controller = php.qualify(cm[1], ctx) + "::" + unesc(cm[2] !== undefined ? cm[2] : cm[3]);
        else if (cm[4]) r.controller = php.qualify(cm[4], ctx);
        else r.controller = unesc(cm[5] !== undefined ? cm[5] : cm[6]);
      }
      const mm = /->methods\(\s*\[([^\]]*)\]/.exec(tail);
      if (mm) r.methods = [...mm[1].matchAll(/['"]([A-Za-z]+)['"]/g)].map((x) => x[1]);
      routes.push(r);
    } else {
      const p = new RegExp("->prefix\\(\\s*(?:" + STR + ")").exec(tail);
      const n = new RegExp("->namePrefix\\(\\s*(?:" + STR + ")").exec(tail);
      imports.push(Object.assign({ type: "routeImport", id: unesc(a), resource: unesc(a), prefix: p ? unesc(p[1] || p[2] || "") : "",
        namePrefix: n ? unesc(n[1] || n[2] || "") : "", kind: b !== undefined ? unesc(b) : "" }, pos));
    }
  }
  return { routes, imports };
}

// The argument list text of an attribute or annotation starting at "(" at i.
function argsAt(text, i) {
  let depth = 0, q = null;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (q) { if (c === "\\") j++; else if (c === q) q = null; continue; }
    if (c === "'" || c === '"') q = c;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") { if (--depth === 0) return text.slice(i + 1, j); }
  }
  return null;
}

// {path, name, methods} of Route(...) arguments, attribute or annotation style.
function routeArgs(args) {
  const out = { path: null, name: null, methods: [] };
  const nc = /\bname\s*[:=]\s*(?:self|static)::(\w+)/.exec(args);
  if (nc) out.nameConst = nc[1];
  let first = true;
  const re = new RegExp("(?:(\\w+)\\s*[:=]\\s*)?(?:" + STR + "|(\\[[^\\]]*\\]|\\{[^}]*\\}))|,", "g");
  let m;
  while ((m = re.exec(args))) {
    if (m[0] === ",") continue;
    const key = m[1];
    const s = m[2] !== undefined ? unesc(m[2]) : m[3] !== undefined ? unesc(m[3]) : null;
    if (!key && first && s !== null) out.path = s;
    else if ((key === "path" || key === "value") && s !== null) out.path = s;
    else if ((key === "path" || (!key && first)) && m[4]) { const f = /=>\s*['"]([^'"]*)['"]/.exec(m[4]); if (f) out.path = f[1]; } // localized: the first
    else if (key === "name" && s !== null) out.name = s;
    else if (key === "methods") out.methods = s !== null ? [s] : [...(m[4] || "").matchAll(/['"]([A-Za-z]+)['"]/g)].map((x) => x[1]);
    first = false;
  }
  return out;
}

// Symfony's default name of a route without one (FrameworkBundle's
// AttributeRouteControllerLoader over AttributeClassLoader); index counts the
// unnamed routes of the method before this one.
function defaultName(cls, method, index) {
  let n = (cls.replace(/\\/g, "_") + "_" + method).toLowerCase();
  if (index > 0) n += "_" + index;
  n = n.replace(/(bundle|controller)_/g, "_");
  if (/(Action|_action)$/.test(method)) n = n.replace(/action(_\d+)?$/, "$1");
  return n.replace(/__/g, "_");
}

// #[Route(...)] / @Route(...) on a controller class and its methods.
function attributeRoutes(text) {
  const routes = [];
  if (!/(#\[|@)Route\b/.test(text)) return { routes, imports: [] };
  const ctx = php.imports(text);
  const decl = /^[^\n*/#]*?\bclass\s+(\w+)/m.exec(text);
  if (!decl) return { routes, imports: [] };
  const cls = (ctx.ns ? ctx.ns + "\\" : "") + decl[1];
  const st = lineStarts(text);
  const re = /(#\[\s*|@|,\s*)Route\s*\(/g;
  const found = [];
  let m;
  while ((m = re.exec(text))) {
    if (m[1][0] === ",") { // inside #[A(...), Route(...)]: an attribute group opens before it on the way back
      const open = text.lastIndexOf("#[", m.index);
      if (open < 0 || /[;{}]/.test(text.slice(open, m.index))) continue;
    }
    const open = m.index + m[0].length - 1;
    const args = argsAt(text, open);
    if (args === null) continue;
    found.push({ at: m.index, end: open + args.length + 2, args: routeArgs(args) });
  }
  const consts = (n) => { const c = new RegExp("\\bconst\\s+(?:\\w+\\s+)?" + n + "\\s*=\\s*(?:" + STR + ")").exec(text); return c ? unesc(c[1] !== undefined ? c[1] : c[2]) : null; };
  let prefix = { path: "", name: "" };
  let lastMethod = null, unnamed = 0;
  for (const f of found) {
    if (f.args.name === null && f.args.nameConst) f.args.name = consts(f.args.nameConst);
    // What follows: the class, or a method.
    const after = text.slice(f.end);
    const target = /^[^;{]*?\b(class\s+\w+|function\s+&?\s*(\w+))/.exec(after);
    if (!target) continue;
    if (target[1].startsWith("class")) { prefix = { path: f.args.path || "", name: f.args.name || "" }; continue; }
    const method = target[2];
    if (method !== lastMethod) { lastMethod = method; unnamed = 0; }
    const name = f.args.name !== null ? prefix.name + f.args.name : defaultName(cls, method, unnamed++);
    let nameAt = f.args.name !== null ? text.indexOf(f.args.name, f.at) : -1;
    if (nameAt < 0 || nameAt > f.end) nameAt = f.end + target.index + target[0].length - method.length;
    const p = positionAt(st, nameAt);
    routes.push({ type: "route", id: name, path: prefix.path + (f.args.path || ""), methods: f.args.methods,
      controller: cls + "::" + method, line: p.line, character: p.character, length: nameAt < f.end ? f.args.name.length : method.length,
      attribute: true });
  }
  return { routes, imports: [] };
}

module.exports = { yamlRoutes, xmlRoutes, phpRoutes, attributeRoutes, routeArgs, defaultName };
