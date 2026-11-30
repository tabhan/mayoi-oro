// Navigation that follows how an Oro bundle is laid out:
//   #[Layout] on a controller action   -> the layout update folders named after its route
//                                         (layouts/<theme>/<route_name>/, as ThemePathProvider adds them)
//   layout: of a file in such a folder -> the route, and through it the controller
//   'bundles/<name>/...' in PHP        -> the bundle's public file
//   a bundle's class                   -> what the bundle holds (hover)
//   a template of a widget container   -> the template Oro's TemplateListener swaps it in for
// Targets: {kind: "layout.route", routes, action, controller} and {kind: "tpl.containers", name,
// names} (a template name that only exists as widget container templates).
"use strict";
const fs = require("fs");
const path = require("path");
const php = require("./php");
const assets = require("./assets");
const layouts = require("./layouts");

const rel = (index, f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r; };
const top = (f) => ({ file: f, line: 0, character: 0 });
const CONTAINERS = ["widget", "dialog"]; // the _widgetContainer values Oro's UI sends

// ---- #[Layout] ----
function layoutTarget(text, pos, index) {
  const lines = text.split("\n");
  const line = lines[pos.line] || "";
  const m = /^\s*#\[/.test(line) ? /(?<![\w$'"\\])Layout\b(?!\s*::)/.exec(line) : null;
  if (!m || pos.character < m.index || pos.character > m.index + 6) return null;
  const fn = /\bfunction\s+&?\s*(\w+)\s*\(/.exec(lines.slice(pos.line).join("\n"));
  const cls = /^[^\n*/#]*?\bclass\s+(\w+)/m.exec(text);
  if (!fn || !cls) return null;
  const ns = php.imports(text).ns;
  const controller = (ns ? ns + "\\" : "") + cls[1] + "::" + fn[1];
  // The attribute's arguments, which may run over several lines, up to the method.
  const action = /^Layout\s*\([^)]*?\baction\s*:\s*['"]([\w.\-]+)['"]/.exec(lines.slice(pos.line, pos.line + 12).join("\n").slice(m.index));
  return { kind: "layout.route", controller, action: action ? action[1] : null,
    routes: [...new Set(index.routesOf(controller).map((r) => r.id))] };
}

// The layout update files of the folders named after the routes (or the action), per folder.
function layoutFolders(index, t) {
  const names = new Set(t.routes.concat(t.action ? [t.action] : []));
  const dirs = new Map();
  for (const e of layouts.scan(index).files.values()) {
    const i = e.rel.indexOf("/");
    if (!e.update || i < 0 || !names.has(e.rel.slice(0, i))) continue;
    const dir = e.file.slice(0, e.file.length - e.rel.length + i);
    if (!dirs.has(dir)) dirs.set(dir, { dir, theme: e.theme, name: e.rel.slice(0, i), files: [] });
    dirs.get(dir).files.push(e.file);
  }
  const mine = (d) => (d.dir.startsWith(path.join(index.root, "vendor") + path.sep) ? 1 : 0);
  return [...dirs.values()].sort((a, b) => mine(a) - mine(b) || (a.dir < b.dir ? -1 : 1));
}

// The route a layout update file belongs to: the folder below the theme, when a route has that name.
function routeOf(index, file) {
  const p = layouts.place(file);
  const i = p ? p.rel.indexOf("/") : -1;
  return i > 0 && !p.imp && index.route(p.rel.slice(0, i)).length ? p.rel.slice(0, i) : null;
}

function target(lang, text, pos, file, index, base) {
  // '@Bundle/Controller/update.html.twig' with no file of its own: its widget containers.
  if (base && base.kind === "template" && !index.templates(base.name).length) {
    const names = variants(index, base.name);
    if (names.length) return { kind: "tpl.containers", name: base.name, names };
  }
  if (lang === "php") {
    const t = layoutTarget(text, pos, index);
    if (t) return t;
    // 'bundles/<name>/...': a public file, when no service, parameter or route has that name.
    if (!base || base.kind !== "maybeService" || !/^\/?bundles\/[^/]+\/./.test(base.id)) return null;
    if (index.service(base.id).length || index.param(base.id).length || index.route(base.id).length) return null;
    const f = assets.bundleFile(index, base.id);
    return f ? { kind: "oro.file", name: base.id, files: [f] } : null;
  }
  if (lang === "yaml" && pos.character <= 6 && /^layout\s*:/.test(text.split("\n")[pos.line] || "")) {
    const route = routeOf(index, file);
    return route ? { kind: "route", id: route } : null;
  }
  return null;
}

const mine = (t) => !!t && t.kind === "layout.route";
const containers = (t) => !!t && t.kind === "tpl.containers";

// The layout updates of a folder, then its Twig block themes.
const filesOf = (d) => d.files.slice().sort().concat(list(d.dir, /\.twig$/).map((n) => path.join(d.dir, n)));

function definitions(index, t) {
  if (containers(t)) return [].concat(...t.names.map((n) => index.templates(n).slice(0, 1).map(top)));
  return mine(t) ? [].concat(...layoutFolders(index, t).map((d) => filesOf(d).map(top))) : null;
}

// Uses: the layout files of a route; the places that name a template of widget containers.
async function references(index, t) {
  if (!containers(t)) return definitions(index, t);
  const u = await index.usages();
  return u.list.filter((x) => x.type === "template" && x.id === t.name);
}

function hover(index, t) {
  if (containers(t)) {
    return ["**template** `" + t.name + "`: no file of that name; Oro renders its widget containers"]
      .concat(t.names.map((n) => "- `" + n + "` — `" + rel(index, index.templates(n)[0]) + "`")).join("\n");
  }
  if (!mine(t)) return null;
  if (!t.routes.length && !t.action) return "**layout**: no route found for `" + t.controller + "`";
  const names = t.routes.concat(t.action ? [t.action] : []);
  const lines = ["**layout** of route " + names.map((n) => "`" + n + "`").join(", ")];
  const dirs = layoutFolders(index, t);
  if (!dirs.length) lines.push("", "No theme has a layout update folder of that name.");
  for (const d of dirs) lines.push("- theme `" + d.theme + "`: `" + rel(index, d.dir) + "/` (" + filesOf(d).map((f) => path.basename(f)).join(", ") + ")");
  return lines.join("\n");
}

// ---- a bundle's class ----
function list(dir, re) {
  try { return fs.readdirSync(dir).filter((n) => re.test(n)).sort(); } catch (e) { return []; }
}

function bundleHover(index, name) {
  const file = index.autoload.file(name);
  const b = file && index.bundles.find((x) => x.file === file);
  if (!b) return null;
  const lines = ["**Oro bundle** `" + b.name + "` — `" + rel(index, b.dir) + "/`"];
  const cfg = list(path.join(b.dir, "Resources/config/oro"), /\.ya?ml$/);
  if (cfg.length) lines.push("- `Resources/config/oro/`: " + cfg.map((n) => n.replace(/\.ya?ml$/, "")).join(", "));
  const schema = path.join(b.dir, "Migrations/Schema");
  const versions = list(schema, /^v\d+(_\d+)*$/).sort((x, y) => {
    const a = x.slice(1).split("_").map(Number), c = y.slice(1).split("_").map(Number);
    for (let i = 0; i < Math.max(a.length, c.length); i++) if ((a[i] || 0) !== (c[i] || 0)) return (a[i] || 0) - (c[i] || 0);
    return 0;
  });
  const installer = list(schema, /Installer\.php$/)[0];
  if (installer || versions.length) {
    lines.push("- migrations: " + [installer ? "installer `Migrations/Schema/" + installer + "`" : "",
      versions.length ? versions.length + " version" + (versions.length > 1 ? "s" : "") + ", latest `Migrations/Schema/" + versions[versions.length - 1] + "/`" : ""]
      .filter(Boolean).join(", "));
  }
  const themes = list(path.join(b.dir, "Resources/views/layouts"), /^[^.]/);
  if (themes.length) lines.push("- layout themes: " + themes.map((n) => "`" + n + "`").join(", "));
  const has = ["Resources/views", "Resources/public", "Resources/translations", "Controller", "Entity"].filter((d) => fs.existsSync(path.join(b.dir, d)));
  if (has.length) lines.push("- folders: " + has.map((d) => "`" + d + "/`").join(", "));
  return lines.join("\n");
}

// ---- templates of widget containers ----
// TemplateListener: with _widgetContainer=dialog, '@Bundle/Controller/update.html.twig' of
// #[Template] becomes '@Bundle/Controller/dialog/update.html.twig' when that file exists
// (else the "widget" one). {base, container} for such a name, or null.
function containerOf(name) {
  const m = /^(@[^/]+\/[^/]+\/)([^/]+)\/(.+)$/.exec(name);
  return m && CONTAINERS.includes(m[2]) ? { base: m[1] + m[3], container: m[2] } : null;
}

function variants(index, name) {
  const m = /^(@[^/]+\/[^/]+\/)(.+)$/.exec(name);
  if (!m || containerOf(name)) return [];
  return CONTAINERS.map((c) => m[1] + c + "/" + m[2]).filter((n) => index.templates(n).length);
}

// The names a template file is loaded by, through the Twig helper of the shared server.
function namesOf(index, file) {
  return require("./twig").namesOf(index, file).map((n) => n.name);
}

// What the Oro layout adds to the hover of a template name, a template file or a class.
function hoverMore(index, t, file) {
  if (!t) return null;
  if (t.kind === "template") {
    const v = variants(index, t.name);
    return v.length ? "Widget containers (Oro swaps them in for `_widgetContainer`): " + v.map((n) => "`" + n + "`").join(", ") : null;
  }
  if (t.kind === "templateFile") {
    const out = [];
    for (const n of namesOf(index, t.file)) {
      const c = containerOf(n);
      if (c) out.push("Widget container `" + c.container + "` of `" + c.base + "`: Oro renders it in place of that template when the request asks for the container.");
    }
    const route = routeOf(index, t.file);
    if (route) out.push("Layout folder of route `" + route + "`" + index.route(route).filter((r) => r.controller).slice(0, 1).map((r) => " → `" + r.controller + "`").join(""));
    return out.join("\n\n") || null;
  }
  if (t.kind === "class" || t.kind === "declaration") return bundleHover(index, t.name);
  void file;
  return null;
}

// A widget container's template is used where the template it stands in for is rendered from PHP.
async function referencesMore(index, t) {
  if (!t || t.kind !== "templateFile") return null;
  const bases = namesOf(index, t.file).map(containerOf).filter(Boolean).map((c) => c.base);
  if (!bases.length) return null;
  const u = await index.usages();
  return u.list.filter((x) => x.type === "template" && x.file.endsWith(".php") && bases.includes(x.id));
}

module.exports = { target, definitions, references, hover, hoverMore, referencesMore, layoutFolders };
