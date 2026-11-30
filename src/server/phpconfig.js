// Symfony PHP config files (ContainerConfigurator): services, aliases,
// prototypes, parameters, and service()/param() references.
"use strict";
const php = require("./php");
const { lineStarts, positionAt } = require("./text");

const STR = "'((?:[^'\\\\]|\\\\.)*)'|\"((?:[^\"\\\\]|\\\\.)*)\"";
const ARG = "(?:" + STR + "|([\\w\\\\]+)::class)";

function unescape(s) { return s.replace(/\\(['"\\])/g, "$1"); }

function isConfig(text) { return /ContainerConfigurator|->services\(\)|\$container->(services|parameters)\(\)/.test(text); }

// Value of an ARG match at group index g: {value, offset, length, isClass}.
function argValue(m, g, ctx, base) {
  const raw = m[g] !== undefined ? m[g] : m[g + 1];
  if (raw !== undefined) {
    const value = unescape(raw);
    return { value, offset: base + m[0].indexOf(raw, 1), length: raw.length, isClass: false };
  }
  if (m[g + 2] !== undefined) {
    return { value: php.qualify(m[g + 2], ctx), offset: base + m[0].indexOf(m[g + 2]), length: m[g + 2].length, isClass: true };
  }
  return null;
}

function parse(text) {
  const defs = [], refs = [];
  if (!isConfig(text)) return { defs, refs };
  const ctx = php.imports(text);
  const st = lineStarts(text);
  const at = (o, len) => Object.assign(positionAt(st, o), { length: len });
  // ->set(id[, class]) / ->alias(id, target) / ->load(namespace, resource)
  const re = new RegExp("->(set|alias|load)\\(\\s*" + ARG + "(?:\\s*,\\s*" + ARG + ")?", "g");
  let m;
  while ((m = re.exec(text))) {
    const a = argValue(m, 2, ctx, m.index);
    if (!a) continue;
    const b = argValue(m, 5, ctx, m.index);
    const stmt = text.slice(Math.max(text.lastIndexOf(";", m.index), text.lastIndexOf("{", m.index)) + 1, m.index);
    const tail = text.slice(re.lastIndex, (text.indexOf(";", re.lastIndex) + 1 || text.length + 1) - 1);
    const pos = at(a.offset, a.length);
    if (m[1] === "set" && /param/i.test(stmt) && !/services\(\)/.test(stmt)) {
      defs.push(Object.assign({ type: "parameter", id: a.value }, pos));
    } else if (m[1] === "set") {
      const d = Object.assign({ type: "service", id: a.value }, pos);
      if (b) d.class = b.value;
      const c = new RegExp("^[^;]*?->class\\(\\s*" + ARG).exec(tail);
      if (!d.class && c) d.class = (argValue(c, 1, ctx, 0) || {}).value;
      if (!d.class && (a.isClass || php.isClassName(a.value))) d.class = a.value;
      for (const k of ["parent", "decorate"]) {
        const p = new RegExp("->" + k + "\\(\\s*(?:" + STR + ")").exec(tail);
        if (p) d[k === "decorate" ? "decorates" : k] = unescape(p[1] !== undefined ? p[1] : p[2]);
      }
      if (d.class) d.class = php.normalize(d.class);
      defs.push(d);
    } else if (m[1] === "alias" && b) {
      defs.push(Object.assign({ type: "service", id: a.value, alias: b.value }, pos));
      refs.push(Object.assign({ type: "service", id: b.value }, at(b.offset, b.length)));
    } else if (m[1] === "load" && b) {
      const ex = /^[^;]*?->exclude\(([^)]*)\)/.exec(tail);
      const exclude = ex ? [...ex[1].matchAll(new RegExp(STR, "g"))].map((x) => unescape(x[1] !== undefined ? x[1] : x[2])) : [];
      defs.push(Object.assign({ type: "prototype", id: a.value, namespace: php.normalize(a.value), resource: b.value, exclude }, pos));
    }
  }
  const rr = new RegExp("\\b(service|ref|inline_service|param)\\(\\s*(?:" + STR + ")", "g");
  while ((m = rr.exec(text))) {
    const raw = m[2] !== undefined ? m[2] : m[3];
    const type = m[1] === "param" ? "parameter" : "service";
    refs.push(Object.assign({ type, id: unescape(raw) }, at(m.index + m[0].indexOf(raw, m[1].length), raw.length)));
  }
  return { defs, refs };
}

module.exports = { parse, isConfig, STR };
