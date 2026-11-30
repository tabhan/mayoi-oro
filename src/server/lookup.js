// Turns cursor targets into LSP locations and hover text.
"use strict";
const fs = require("fs");
const path = require("path");
const { toUri } = require("./text");
const platform = require("./platform");
const js = require("./js");

const loc = (file, p) => ({ uri: toUri(file), range: { start: { line: p.line, character: p.character },
  end: { line: p.line, character: p.character + (p.length || 0) } } });

function rel(index, f) {
  const r = path.relative(index.root, f);
  return r.startsWith("..") ? f : r;
}

function methodClass(index, t) {
  return t.cls || (t.service ? index.classOf(t.service) : null);
}

// The file of a JS module name imported by file: {file, own}, or null. own: the
// platform named it; otherwise Node's rules did (relative paths, node_modules).
function jsModule(index, t, file) {
  const mine = platform.jsModule ? platform.jsModule(index, t.name, file) : null;
  if (mine) return { file: mine, own: true };
  const f = js.resolve(index.root, t.name, file);
  return f ? { file: f, own: false } : null;
}

// What a name a module gave means (see js.importAt): the place in the module's file that
// declares the export, or its member, with that line as snippet. null when the module or
// the member is not found.
function jsImport(index, t, file) {
  const m = jsModule(index, { name: t.module }, file);
  if (!m) return null;
  if (!/\.(m?js|cjs|jsx|tsx?)$/.test(m.file)) return t.member ? null : { file: m.file, line: 0, character: 0 };
  let text;
  try { text = fs.readFileSync(m.file, "utf8"); } catch (e) { return null; }
  const e = js.exported(text, t.name, t.member);
  if (t.member && !e.found) return null;
  const snippet = e.found ? (text.split("\n")[e.line] || "").trim().slice(0, 200) : "";
  return { file: m.file, line: e.line, character: e.character, length: e.found ? (t.member || "").length : 0, snippet };
}

// Locations for a target (empty when nothing is known).
function definitions(index, t, file) {
  if (!t) return [];
  const mine = platform.definitions(index, t, file);
  if (mine) return mine.map((p) => loc(p.file, p));
  const out = [];
  switch (t.kind) {
    case "class": { const l = index.autoload.locate(t.name); if (l) out.push(loc(l.file, l)); break; }
    case "service":
      for (const d of index.service(t.id)) out.push(loc(d.file, d));
      break;
    case "maybeService": // a bare string: a service id, else a parameter or route name
      for (const d of index.service(t.id)) out.push(loc(d.file, d));
      if (!out.length) for (const d of index.param(t.id)) out.push(loc(d.file, d));
      if (!out.length) for (const d of index.route(t.id)) out.push(loc(d.file, d));
      break;
    case "route": for (const d of index.route(t.id)) out.push(loc(d.file, d)); break;
    case "template": for (const f of index.templates(t.name)) out.push(loc(f, { line: 0, character: 0 })); break;
    case "twigFunction":
    case "twigFilter":
    case "twigTest":
      for (const d of index.twig[t.kind].get(t.id) || []) {
        const l = d.cls && d.method ? index.autoload.locateMethod(d.cls, d.method) : null;
        out.push(l ? loc(l.file, l) : loc(d.file, d));
      }
      break;
    case "routeKey": // a route's name in a routing file: its controller
      for (const d of index.route(t.id)) {
        if (d.file !== file || !d.controller) continue;
        const [c, m] = d.controller.split("::");
        const l = m ? index.autoload.locateMethod(c, m) : index.autoload.locate(c);
        if (l) out.push(loc(l.file, l));
      }
      break;
    case "methodDeclaration": // routes from routing files (attribute routes sit above the method)
      for (const d of index.routesOf(t.controller)) if (!d.attribute) out.push(loc(d.file, d));
      break;
    case "serviceClass": {
      const c = index.classOf(t.id);
      const l = c && index.autoload.locate(c);
      if (l) out.push(loc(l.file, l));
      break;
    }
    case "parameter": for (const d of index.param(t.id)) out.push(loc(d.file, d)); break;
    case "method": {
      const c = methodClass(index, t);
      const l = c && (index.autoload.locateMethod(c, t.name) || (t.orClass ? index.autoload.locate(c) : null));
      if (l) out.push(loc(l.file, l));
      break;
    }
    case "file": {
      const p = index.resolvePath(file, t.path);
      if (p && /[*{]/.test(t.path)) break;
      try { if (p && fs.statSync(p).isFile()) out.push(loc(p, { line: 0, character: 0 })); } catch (e) { /* missing */ }
      break;
    }
    case "declaration":
      for (const d of index.classEntries(t.name)) out.push(loc(d.file, d));
      break;
    case "jsModule": {
      const m = jsModule(index, t, file);
      if (m) out.push(loc(m.file, { line: 0, character: 0 }));
      break;
    }
    case "jsImport": {
      const p = jsImport(index, t, file);
      if (p) out.push(loc(p.file, p));
      break;
    }
  }
  return out;
}

// Places that use a template or route, from templates and src/ PHP.
async function usageRefs(index, t) {
  const u = await index.usages();
  if (t.kind === "route") return u.list.filter((x) => x.type === "route" && x.id === t.id).map((x) => loc(x.file, x));
  const want = new Set(index.templates(t.name));
  if (!want.size) return [];
  const cache = new Map();
  const files = (n) => { if (!cache.has(n)) cache.set(n, index.templates(n)); return cache.get(n); };
  return u.list.filter((x) => x.type === "template" && files(x.id).some((f) => want.has(f))).map((x) => loc(x.file, x));
}

// Everything that refers to a target: config references, plus the template,
// route and platform usages from the lazy scan.
async function referencesOf(index, t) {
  if (!t) return [];
  const mine = await platform.references(index, t);
  if (mine) return mine.map((p) => loc(p.file, p));
  if (t.kind === "template" || t.kind === "route") return usageRefs(index, t);
  return references(index, t);
}

// Locations for a definitions request: a target with useReferences lists its references.
async function definitionsOf(index, t, file) {
  if (t && t.useReferences) return referencesOf(index, t);
  return definitions(index, t, file);
}

// Config references of a target: places that use a service or parameter.
function references(index, t) {
  if (!t) return [];
  let id = t.id, map = index.serviceRefs;
  if (t.kind === "parameter") map = index.paramRefs;
  else if (t.kind === "declaration") {
    const out = [];
    for (const d of index.classEntries(t.name)) {
      out.push(loc(d.file, d));
      if (d.type === "service") for (const r of map.get(d.id) || []) out.push(loc(r.file, r));
    }
    return out;
  } else if (!["service", "maybeService", "serviceClass"].includes(t.kind)) return [];
  const defs = t.kind === "parameter" ? index.param(id) : index.service(id);
  return defs.map((d) => loc(d.file, d)).concat((map.get(id) || []).map((r) => loc(r.file, r)));
}

function where(index, d) { return "`" + rel(index, d.file) + ":" + (d.line + 1) + "`"; }

function routeLine(index, d) {
  return "- `" + d.id + "` " + (d.methods && d.methods.length ? d.methods.join("|") + " " : "") + "`" + (d.fullPath || d.path || "") + "`"
    + (d.controller ? " → `" + d.controller + "`" : "") + " in " + where(index, d);
}

function hover(index, t, file) {
  if (!t) return null;
  const mine = platform.hover(index, t);
  if (mine) return mine;
  const lines = [];
  if (t.kind === "jsModule") {
    const m = jsModule(index, t, file);
    return m ? "**module** `" + t.name + "` — `" + rel(index, m.file) + "`" : null;
  }
  if (t.kind === "jsImport") {
    const p = jsImport(index, t, file);
    if (!p) return null;
    return "**module** `" + t.module + "`" + (t.member ? " · `" + t.member + "`" : "") + " — `" + rel(index, p.file) + ":" + (p.line + 1) + "`"
      + (p.snippet ? "\n```javascript\n" + p.snippet + "\n```" : "");
  }
  if (t.kind === "template") {
    const files = index.templates(t.name);
    if (!files.length) return "**template** `" + t.name + "` (not found)";
    lines.push("**template** `" + t.name + "`");
    files.forEach((f, i) => lines.push("- `" + rel(index, f) + "`" + (i === 0 && files.length > 1 ? " (used)" : "")));
    return lines.join("\n");
  }
  if (index.twig && index.twig[t.kind]) {
    const defs = index.twig[t.kind].get(t.id) || [];
    if (!defs.length) return null;
    lines.push("**Twig " + t.kind.slice(4).toLowerCase() + "** `" + t.id + "`");
    for (const d of defs) lines.push("- " + (d.cls && d.method ? "`" + d.cls + "::" + d.method + "()`" : d.func ? "`" + d.func + "()`" : "") + " in " + where(index, d));
    return lines.join("\n");
  }
  if (t.kind === "maybeService" && !index.service(t.id).length && !index.param(t.id).length && index.route(t.id).length) t = { kind: "route", id: t.id };
  if (t.kind === "route" || t.kind === "routeKey") {
    const defs = index.route(t.id);
    if (!defs.length) return null;
    lines.push("**route** `" + t.id + "`");
    for (const d of defs) lines.push(routeLine(index, d));
    return lines.join("\n");
  }
  if (t.kind === "methodDeclaration") {
    const defs = index.routesOf(t.controller);
    if (!defs.length) return null;
    lines.push("**Routes**");
    for (const d of defs) lines.push(routeLine(index, d));
    return lines.join("\n");
  }
  if (t.kind === "maybeService" && !index.service(t.id).length && index.param(t.id).length) t = { kind: "parameter", id: t.id };
  if (t.kind === "service" || t.kind === "maybeService" || t.kind === "serviceClass") {
    const defs = index.service(t.id);
    if (!defs.length) return null;
    const c = index.classOf(t.id);
    lines.push("**service** `" + t.id + "`" + (c ? " → `" + c + "`" : ""));
    for (const d of defs) lines.push("- " + (d.alias ? "alias of `" + d.alias + "` in " : "") + where(index, d));
  } else if (t.kind === "parameter") {
    const defs = index.param(t.id);
    if (!defs.length) return null;
    lines.push("**parameter** `" + t.id + "`");
    for (const d of defs) lines.push("- " + where(index, d));
  } else if (t.kind === "class") {
    const f = index.autoload.file(t.name);
    lines.push("**class** `" + t.name + "`" + (f ? " — `" + rel(index, f) + "`" : " (not found through Composer autoload)"));
    for (const d of index.classes.get(t.name) || []) if (d.id !== t.name) lines.push("- service `" + d.id + "` in " + where(index, d));
  } else if (t.kind === "declaration") {
    const defs = index.classEntries(t.name);
    if (!defs.length) return null;
    lines.push("**Symfony services**");
    for (const d of defs) {
      lines.push("- " + (d.type === "prototype" ? "registered by `" + d.namespace + "` resource in " : "`" + d.id + "` in ") + where(index, d));
    }
  } else return null;
  return lines.join("\n");
}

module.exports = { jsModule, definitions, definitionsOf, references, referencesOf, usageRefs, hover, loc };
