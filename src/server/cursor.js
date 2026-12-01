// What the cursor is on, per file kind: a target to look up.
// Targets: {kind: "class", name} | {kind: "service", id} | {kind: "parameter", id}
//        | {kind: "method", cls?, service?, name} | {kind: "file", path}
//        | {kind: "serviceClass", id} (a service id key: its class)
"use strict";
const yaml = require("./yaml");
const xml = require("./xml");
const php = require("./php");
const twig = require("./twig");
const { lineStarts, offsetAt } = require("./text");

// The scalar around col in a line: {text, start, quoted}.
// yaml: # starts a comment and quotes have no backslash escapes outside "...".
function scalarAt(line, col, yamlRules) {
  let q = null, qs = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === "\\" && (!yamlRules || q === '"')) { i++; continue; }
      if (c === q) { if (i >= col && qs <= col) return { text: line.slice(qs + 1, i), start: qs + 1, quoted: true }; q = null; }
    } else if (c === "'" || c === '"') { q = c; qs = i; } else if (yamlRules && c === "#" && i > 0 && /\s/.test(line[i - 1])) break;
  }
  const stop = /[\s,\[\]{}'"]/;
  let a = col, b = col;
  while (a > 0 && !stop.test(line[a - 1])) a--;
  while (b < line.length && !stop.test(line[b])) b++;
  let text = line.slice(a, b);
  if (text.endsWith(":")) text = text.slice(0, -1);
  return text ? { text, start: a, quoted: false } : null;
}

// %param% around col within s (col relative to s).
function paramAt(s, col) {
  const re = /%([^%\s]+)%/g;
  let m;
  while ((m = re.exec(s))) if (col >= m.index && col <= m.index + m[0].length) return m[1];
  return null;
}

// A route's controller: Class::method, service.id::method, service.id:method
// (old), an invokable Class or service id.
function controllerTarget(s) {
  const m = /^(.+?)::?(\w+)$/.exec(s);
  if (m) return php.isClassName(m[1]) ? { kind: "method", cls: php.normalize(m[1]), name: m[2] } : { kind: "method", service: m[1], name: m[2] };
  return php.isClassName(s) ? { kind: "method", cls: php.normalize(s), name: "__invoke", orClass: true }
    : { kind: "method", service: s, name: "__invoke", orClass: true };
}

function classify(text) {
  if (text.includes("::")) {
    const [c, meth] = text.split("::");
    if (php.isClassName(c) || /^\w+$/.test(c)) return { kind: "method", cls: php.normalize(c), name: meth };
  }
  if (php.isClassName(text)) return { kind: "class", name: php.normalize(text) };
  return null;
}

function yamlTarget(text, pos) {
  const src = text.split("\n");
  const line = (src[pos.line] || "").replace(/\r$/, "");
  const sc = scalarAt(line, pos.character, true);
  if (!sc) return null;
  // "App\\Foo" in double quotes is App\Foo.
  const s = sc.quoted && line[sc.start - 1] === '"' ? sc.text.replace(/\\\\/g, "\\") : sc.text;
  const prm = paramAt(s, pos.character - sc.start);
  if (prm) return { kind: "parameter", id: prm };
  if (twig.isTemplateName(s)) return { kind: "template", name: s };
  const before = line.slice(0, sc.start);
  if (/!service\s+$/.test(before)) return { kind: "service", id: s };
  // @SomeBundle/path is a bundle resource (a file), not a service reference.
  if (/^@[?!=]?[^@]/.test(s) && !/^@\w+Bundle\//.test(s)) return { kind: "service", id: s.replace(/^@[?!=]?/, "") };
  const ls = yaml.lines(text);
  const idx = ls.findIndex((l) => l.line === pos.line);
  const l = ls[idx];
  if (!l) return classify(s);
  const anc = yaml.ancestors(ls, idx).map((a) => a.key);
  const top = anc.length && /^when@/.test(anc[0]) ? anc.slice(1) : anc;
  const onKey = l.key !== null && pos.character >= l.keyCol && pos.character <= l.keyCol + l.keyLen;
  if (onKey) {
    if (top.length === 0) return { kind: "routeKey", id: l.key };
    if (top.length === 1 && top[0] === "services") return php.isClassName(l.key) ? classify(l.key) : { kind: "serviceClass", id: l.key };
    if (top.length === 1 && top[0] === "parameters") return { kind: "parameter", id: l.key };
    // calls: - setFoo: [...] (method as key)
    if (l.dash && top.length >= 3 && top[0] === "services" && top[2] === "calls") return { kind: "method", service: top[1], name: l.key };
    return classify(s);
  }
  const key = l.key;
  if (key === "resource" || (key === null && top[top.length - 1] === "imports")) {
    const r = /^\{?\s*resource\s*:\s*['"]?([^'",}]+)/.exec(l.value);
    const p = key === "resource" ? s : r ? r[1].trim() : s;
    if (!php.isClassName(p)) return { kind: "file", path: p };
  }
  if (["alias", "parent", "decorates"].includes(key) || (key === null && /\b(alias|parent|decorates)\s*:\s*$/.test(before))) {
    return { kind: "service", id: s.replace(/^@/, "") };
  }
  if (key === "method") return { kind: "method", service: top[1], name: s };
  if (key === "controller" || key === "_controller" || /\b_?controller\s*:\s*['"]?$/.test(before)) return controllerTarget(s);
  // factory: ['@id', method] / [Class, method]; calls: - [method, [...]]
  const flow = /\[\s*([^,\]]+?)\s*,\s*([^,\]]+?)\s*[\],]/.exec(line);
  if (flow) {
    const first = yaml.unquote(flow[1]);
    const second = yaml.unquote(flow[2]);
    const inFactory = key === "factory" || key === "configurator" || /\b(factory|configurator)\s*:\s*\[\s*$/.test(line.slice(0, line.indexOf(flow[0]) + 1));
    if (inFactory && s === second) {
      return /^@/.test(first) ? { kind: "method", service: first.slice(1), name: second } : { kind: "method", cls: php.normalize(first), name: second };
    }
    if (l.dash && top[top.length - 1] === "calls" && s === first && line.indexOf(flow[0]) <= l.valueCol + 1) {
      return { kind: "method", service: top[top.length - 2], name: first };
    }
  }
  if ((key === "class" || key === "factory") && php.isClassName(s)) return classify(s);
  const c = classify(s);
  if (c) return c;
  return { kind: "maybeService", id: s };
}

function xmlTarget(text, pos) {
  const st = lineStarts(text);
  const off = offsetAt(st, text, pos);
  const a = xml.attributeAt(text, off);
  if (!a) {
    // <default key="_controller">X::y</default>: the cursor is in the element's text.
    const all = xml.tags(text);
    const t = all.filter((x) => x.end <= off).pop();
    if (t && !t.close && t.name === "default" && t.attrs.key && t.attrs.key.value === "_controller") {
      const close = text.indexOf("<", t.end);
      const raw = text.slice(t.end, close < 0 ? undefined : close);
      if (raw.trim() && (close < 0 || off <= close)) return controllerTarget(xml.decode(raw.trim()));
    }
  }
  if (!a || !a.attr) {
    // %param% in element text
    const ls = text.split("\n")[pos.line] || "";
    const p = paramAt(ls, pos.character);
    return p ? { kind: "parameter", id: p } : null;
  }
  const t = a.tag, k = a.attr, v = a.value;
  const p = paramAt(v, off - t.attrs[k].offset);
  if (p) return { kind: "parameter", id: p };
  if (twig.isTemplateName(v)) return { kind: "template", name: v };
  if (t.name === "service" && k === "id") return php.isClassName(v) ? classify(v) : { kind: "serviceClass", id: v };
  if (["class", "namespace"].includes(k) && php.isClassName(v)) return classify(v);
  if (t.name === "parameter" && k === "key") return { kind: "parameter", id: v };
  if (["alias", "parent", "decorates", "service"].includes(k)) return { kind: "service", id: v.replace(/^@/, "") };
  if (k === "id" && t.attrs.type && t.attrs.type.value === "service") return { kind: "service", id: v.replace(/^@/, "") };
  if (k === "controller" && t.name === "route") return controllerTarget(v);
  if (k === "resource") return { kind: "file", path: v };
  if (k === "method" && (t.name === "call" || t.name === "factory" || t.name === "configurator")) {
    if (t.attrs.class) return { kind: "method", cls: php.normalize(t.attrs.class.value), name: v };
    if (t.attrs.service) return { kind: "method", service: t.attrs.service.value, name: v };
    const svc = xml.enclosingService(a.tags, a.index);
    if (svc && svc.attrs.id) return { kind: "method", service: svc.attrs.id.value, name: v };
  }
  if (k === "id") return { kind: "maybeService", id: v };
  return classify(v);
}

// PHP: string literals naming services or parameters, and class declarations.
function phpTarget(text, pos) {
  const line = (text.split("\n")[pos.line] || "").replace(/\r$/, "");
  const decl = /\b(class|interface|trait|enum)\s+(\w+)/.exec(line);
  if (decl) {
    const s = decl.index + decl[0].length - decl[2].length;
    if (pos.character >= s && pos.character <= s + decl[2].length && !/^\s*(\*|\/\/|#)/.test(line)) {
      const ctx = php.imports(text);
      return { kind: "declaration", name: ctx.ns ? ctx.ns + "\\" + decl[2] : decl[2] };
    }
  }
  const fn = /\bfunction\s+&?\s*(\w+)\s*\(/.exec(line);
  if (fn) {
    const s = fn.index + fn[0].indexOf(fn[1], 8);
    const cls = /^[^\n*/#]*?\b(?:class|trait|enum)\s+(\w+)/m.exec(text);
    if (cls && pos.character >= s && pos.character <= s + fn[1].length) {
      const ctx = php.imports(text);
      return { kind: "methodDeclaration", controller: (ctx.ns ? ctx.ns + "\\" : "") + cls[1] + "::" + fn[1] };
    }
  }
  // #[Template] / @Template without a name: the template guessed from the action below it.
  const tpl = /^\s*(#\[|(\/?\*+\s*)?@\s*(?:[\w\\]+\\)?Template\b)/.test(line) ? /(?<![\w$'"])Template\b(?!\s*\(\s*(?:template\s*:\s*)?['"]|::)/.exec(line) : null;
  if (tpl) {
    const s = tpl.index;
    const next = /\bfunction\s+&?\s*(\w+)\s*\(/.exec(text.split("\n").slice(pos.line).join("\n"));
    const cls = /^[^\n*/#]*?\bclass\s+(\w+)/m.exec(text);
    if (next && cls && pos.character >= s && pos.character <= s + 8) {
      const ctx = php.imports(text);
      return { kind: "templateGuess", cls: (ctx.ns ? ctx.ns + "\\" : "") + cls[1], method: next[1] };
    }
  }
  const sc = scalarAt(line, pos.character);
  if (!sc || !sc.quoted) return null;
  const s = sc.text.replace(/\\\\/g, "\\");
  const prm = paramAt(sc.text, pos.character - sc.start);
  if (prm) return { kind: "parameter", id: prm };
  // '@AcmeBundle/Resources/...' (locateResource, file locators): a file of the bundle.
  if (/^@\w+Bundle\/./.test(s) && (!twig.isTemplateName(s) || /^@\w+Bundle\/Resources\//.test(s))) return { kind: "file", path: s };
  if (twig.isTemplateName(s)) return { kind: "template", name: s };
  const before = line.slice(0, sc.start - 1);
  if (/\bparam\(\s*$/.test(before)) return { kind: "parameter", id: s };
  if (/(?:\b|->)(generateUrl|redirectToRoute|generate|path|url)\(\s*$/.test(before)) return { kind: "route", id: s };
  if (/->controller\(\s*$/.test(before)) return controllerTarget(s);
  if (/\b(service|ref|inline_service)\(\s*$|->(parent|decorate)\(\s*$|->alias\([^,]+,\s*$/.test(before)) return { kind: "service", id: s };
  return { kind: "maybeService", id: s };
}

const twigTarget = twig.twigTarget;

// Whether the cursor is inside a quoted string of its line (the proxy does not wait for the
// index where it is not).
function stringAt(text, pos) {
  const starts = lineStarts(text);
  if (pos.line >= starts.length) return null;
  const a = starts[pos.line];
  const b = text.indexOf("\n", a);
  const s = scalarAt(text.slice(a, b < 0 ? text.length : b), pos.character, false);
  return s && s.quoted ? s : null;
}

module.exports = { stringAt, twigTarget, controllerTarget, yamlTarget, xmlTarget, phpTarget, scalarAt, paramAt };
