// Oro workflows (Resources/config/oro/workflows.yml and the files it imports): workflow
// definitions, the names local to a workflow (steps, attributes, transitions, transition
// definitions), imports, and the cursor targets, lookups and hover that follow.
//
// Platform kinds: "workflow" (a workflow key under workflows:, part=true, or an `as:` value of an
// import, via=true), "workflow.ref" (the workflow: value of an import), "wf.import" (one import
// item), "wf.local" (a step, attribute, transition or transition definition: section, wf) and
// "wf.ref" (a use of such a name).
//
// Import semantics (WorkflowBundle/Configuration/Import): { resource: f } merges the file into the
// importing file's content; { workflow: X, as: Y, replace: [...] } and { resource: f, workflow: X,
// as: Y, replace: [...] } merge the parts of workflow X (of file f, or of any workflows file) into
// workflow Y. So the scope of workflow Y is its own parts plus the parts of every workflow it
// imports (minus the replaced section.name paths); names never leak into other workflows.
"use strict";
const path = require("path");
const yaml = require("./yaml");
const { scalarAt } = require("./cursor");

const posix = (f) => f.split(path.sep).join("/");
const ORO_YML = /\/Resources\/config\/oro\/.+\.ya?ml$/;
const isWfFile = (f) => ORO_YML.test(posix(f)) && !/\/(actions|datagrids|acls|routing|navigation|placeholders|api|system_configuration|entity_extend|entity_configs|requirejs|jsmodules)\.ya?ml$/.test(posix(f));
const SECTIONS = new Set(["steps", "attributes", "transitions", "transition_definitions"]);
const LABEL = { steps: "step", attributes: "attribute", transitions: "transition", transition_definitions: "transition definition" };
const NAME = /^[\w][\w.\-]*$/;
const NOT_A_NAME = new Set(["null", "true", "false"]);
const rel = (index, f) => { const r = path.relative(index.root, f); return r.startsWith("..") ? f : r; };
const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };

// ---- reading one file ----
const clean = (it) => { const q = /^['"]/.test(it.text) ? 1 : 0; return { text: yaml.unquote(it.text), col: it.col + q }; };
const names = (l) => {
  if (!l.value) return [];
  if (l.value.startsWith("[")) {
    const end = l.value.lastIndexOf("]");
    return yaml.flowItems(l.value.slice(1, end < 0 ? undefined : end), l.valueCol + 1).map(clean);
  }
  return [clean({ text: l.value, col: l.valueCol })];
};

// The names a line uses: {section, items: [{text, col}]}. section is a local section, or
// "route" / "datagrid" for init_routes / init_datagrids. anc: ancestor keys of the line.
function refsOf(l, anc) {
  if (anc[0] !== "workflows" || anc.length < 2) return null;
  const done = (section, items) => {
    items = items.filter((x) => NAME.test(x.text) && !NOT_A_NAME.has(x.text));
    return items.length ? { section, items } : null;
  };
  if (l.key !== null && !l.dash) {
    if (anc.length === 2) {
      if (l.key === "start_step") return done("steps", names(l));
      if (l.key === "entity_attribute") return done("attributes", names(l));
    } else if (anc.length === 4 && anc[2] === "transitions") {
      if (l.key === "step_to") return done("steps", names(l));
      if (l.key === "transition_definition") return done("transition_definitions", names(l));
      if (l.key === "init_routes") return done("route", names(l));
      if (l.key === "init_datagrids") return done("datagrid", names(l));
    } else if (anc.length === 4 && anc[2] === "steps" && l.key === "allowed_transitions") return done("transitions", names(l));
    else if (anc.length === 5 && anc[2] === "transitions" && anc[4] === "conditional_steps_to") {
      return done("steps", [{ text: l.key, col: l.keyCol + (l.keyLen > l.key.length ? 1 : 0) }]);
    }
  } else if (l.key === null && l.dash && l.value && anc.length === 5) {
    if (anc[2] === "steps" && anc[4] === "allowed_transitions") return done("transitions", [clean({ text: l.value, col: l.valueCol })]);
    if (anc[2] === "transitions" && anc[4] === "init_routes") return done("route", [clean({ text: l.value, col: l.valueCol })]);
    if (anc[2] === "transitions" && anc[4] === "init_datagrids") return done("datagrid", [clean({ text: l.value, col: l.valueCol })]);
  }
  return null;
}

// The items of the top-level imports list: [{line, fields: {resource|workflow|as: {text, col, line}}, replace: []}].
function importItems(ls, ancs) {
  const items = [];
  let cur = null;
  const put = (key, raw, col, line) => {
    raw = (raw || "").trim();
    if (!raw || !cur) return;
    if (key === "replace") {
      if (raw.startsWith("[")) {
        const end = raw.lastIndexOf("]");
        for (const it of yaml.flowItems(raw.slice(1, end < 0 ? undefined : end), col + 1)) cur.replace.push(clean(it).text);
      }
      return;
    }
    if (key === "resource" || key === "workflow" || key === "as") {
      const c = clean({ text: raw, col });
      cur.fields[key] = { text: c.text, col: c.col, line };
    }
  };
  ls.forEach((l, i) => {
    const anc = ancs[i];
    if (anc.length === 1 && anc[0] === "imports") {
      if (l.dash) {
        cur = { line: l.line, fields: {}, replace: [] };
        items.push(cur);
        if (l.key === null && l.value.startsWith("{")) {
          const m = yaml.inlineMap(l.value, l.valueCol);
          for (const k of Object.keys(m)) put(k, m[k].value, m[k].col, l.line);
        } else if (l.key !== null) put(l.key, l.value, l.valueCol, l.line);
      } else if (cur && l.key !== null) put(l.key, l.value, l.valueCol, l.line);
    } else if (cur && anc.length === 2 && anc[0] === "imports" && anc[1] === "replace" && l.dash && l.key === null) cur.replace.push(yaml.unquote(l.value));
  });
  return items;
}

function indexFile(index, file, text) {
  if (!isWfFile(file) || !/^(workflows|imports)\s*:/m.test(text)) return [];
  const ls = yaml.lines(text);
  const ancs = yaml.allAncestors(ls);
  const out = [];
  ls.forEach((l, i) => {
    const anc = ancs[i];
    if (anc[0] !== "workflows") return;
    if (l.key !== null && !l.dash) {
      if (anc.length === 1) {
        out.push({ kind: "workflow", part: true, name: l.key, line: l.line, character: l.keyCol, length: l.keyLen });
        return;
      }
      if (anc.length === 3 && SECTIONS.has(anc[2])) {
        out.push({ kind: "wf.local", name: l.key, section: anc[2], wf: anc[1], line: l.line, character: l.keyCol, length: l.keyLen });
        return;
      }
    }
    const r = refsOf(l, anc);
    if (!r || r.section === "route" || r.section === "datagrid") return;
    for (const it of r.items) out.push({ kind: "wf.ref", name: it.text, section: r.section, wf: anc[1], line: l.line, character: it.col, length: it.text.length });
  });
  if (/^imports\s*:/m.test(text)) {
    for (const it of importItems(ls, ancs)) {
      const f = it.fields;
      out.push({ kind: "wf.import", name: (f.workflow || f.resource || { text: "" }).text, line: it.line,
        resource: f.resource && f.resource.text, workflow: f.workflow && f.workflow.text, as: f.as && f.as.text, replace: it.replace });
      if (f.workflow) out.push({ kind: "workflow.ref", name: f.workflow.text, line: f.workflow.line, character: f.workflow.col, length: f.workflow.text.length });
      if (f.as) out.push({ kind: "workflow", via: true, from: f.workflow && f.workflow.text, name: f.as.text, line: f.as.line, character: f.as.col, length: f.as.text.length });
    }
  }
  return out;
}

// ---- the import graph ----
const graphs = new WeakMap(); // index._platform -> graph (rebuilt whenever the index is)
const EMPTY = new Set();

// Where an import's resource is: "@Bundle:file" means the bundle's Resources/config/oro/file.
function resolveImport(index, file, resource) {
  const m = /^@(\w+Bundle):(.*)$/.exec(resource);
  if (m) { const d = index.bundleDir(m[1]); return d ? path.join(d, "Resources", "config", "oro", m[2]) : null; }
  return index.resolvePath(file, resource);
}

// {byName: name -> [{file, key, skip}], owners: "file\0key" -> [names]}
function graph(index) {
  const plat = index._platform;
  if (!plat) return { byName: new Map(), owners: new Map() };
  if (graphs.has(plat)) return graphs.get(plat);
  const parts = new Map(), imps = new Map();
  for (const list of (plat.get("workflow") || new Map()).values()) for (const d of list) if (d.part) push(parts, d.file, d.name);
  for (const list of (plat.get("wf.import") || new Map()).values()) for (const d of list) push(imps, d.file, d);
  for (const l of imps.values()) l.sort((a, b) => a.line - b.line);
  const own = (f) => (parts.get(f) || []).map((k) => ({ file: f, key: k, name: k, skip: EMPTY }));
  const memo = new Map(), active = new Set(), partial = new Map();
  const files = new Set([...parts.keys(), ...imps.keys()]);
  const evalFile = (f) => {
    if (!f || !files.has(f)) return [];
    if (memo.has(f)) return memo.get(f);
    // An import cycle: what the file has merged so far and its own workflows are known (as in Oro).
    if (active.has(f)) return partial.get(f).concat(own(f));
    active.add(f);
    const out = [];
    partial.set(f, out);
    for (const imp of imps.get(f) || []) {
      if (imp.workflow && imp.as) {
        let src;
        if (imp.resource) src = evalFile(resolveImport(index, f, imp.resource));
        else {
          src = [];
          for (const r of files) if (/\/workflows\.ya?ml$/.test(posix(r))) src.push(...evalFile(r));
        }
        const skip = new Set((imp.replace || []).filter((p) => p.split(".").length === 2));
        for (const e of src) if (e.name === imp.workflow) out.push({ file: e.file, key: e.key, name: imp.as, skip: skip.size ? new Set([...e.skip, ...skip]) : e.skip });
      } else if (imp.resource) out.push(...evalFile(resolveImport(index, f, imp.resource)));
    }
    out.push(...own(f));
    active.delete(f);
    memo.set(f, out);
    return out;
  };
  const all = [];
  for (const f of files) if (/\/workflows\.ya?ml$/.test(posix(f))) all.push(...evalFile(f));
  for (const f of files) all.push(...evalFile(f)); // files no workflows.yml reaches count by their own keys
  const byName = new Map(), owners = new Map(), seen = new Set();
  for (const e of all) {
    const k = e.name + "\0" + e.file + "\0" + e.key + "\0" + [...e.skip].join(",");
    if (seen.has(k)) continue;
    seen.add(k);
    push(byName, e.name, e);
    const ok = e.file + "\0" + e.key;
    if (!owners.has(ok)) owners.set(ok, []);
    if (!owners.get(ok).includes(e.name)) owners.get(ok).push(e.name);
  }
  const g = { byName, owners };
  graphs.set(plat, g);
  return g;
}

// The workflows a part (a key under workflows: of a file) is read as: the workflow of that name
// (a part of order_flow does not see what express_flow, which imports order_flow, defines), or,
// when the file only reaches other workflows through imports (a shared include), those.
function wfsOf(index, file, key) {
  const o = graph(index).owners.get(file + "\0" + key);
  return !o || o.includes(key) ? [key] : o;
}

// Definitions of a local name within workflows wfs.
function localDefs(index, wfs, section, name) {
  const g = graph(index);
  const scope = wfs.flatMap((w) => g.byName.get(w) || []);
  const inScope = (d) => scope.some((e) => e.file === d.file && e.key === d.wf && !e.skip.has(section + "." + name));
  return index.platformDefs("wf.local", name).filter((d) => d.section === section && inScope(d));
}
function localUses(index, wfs, section, name) {
  const g = graph(index);
  const scope = wfs.flatMap((w) => g.byName.get(w) || []);
  return index.platformDefs("wf.ref", name).filter((d) => d.section === section && scope.some((e) => e.file === d.file && e.key === d.wf));
}

// ---- cursor ----
const inside = (p, pos) => pos.character >= p.col && pos.character <= p.col + p.text.length;

// In a workflow file: workflow keys and local definition keys (they list their uses), local names
// that are used, imports, init_routes / init_datagrids items.
function fileTarget(lang, text, pos, file, index) {
  if (lang !== "yaml" || !isWfFile(file) || !/^(workflows|imports)\s*:/m.test(text)) return null;
  const ls = yaml.lines(text);
  const idx = ls.findIndex((l) => l.line === pos.line);
  const l = ls[idx];
  if (!l) return null;
  const ancs = yaml.allAncestors(ls);
  const anc = ancs[idx];
  if (anc[0] === "imports") {
    const it = importItems(ls, ancs).find((x) => Object.values(x.fields).some((f) => f.line === pos.line && inside(f, pos)));
    if (!it) return null;
    const hit = (n) => it.fields[n] && it.fields[n].line === pos.line && inside(it.fields[n], pos);
    if (hit("workflow")) return { kind: "workflow", name: it.fields.workflow.text };
    if (hit("as")) return { kind: "workflow", name: it.fields.as.text, useReferences: true };
    const m = hit("resource") && /^@(\w+Bundle):(.+)$/.exec(it.fields.resource.text);
    return m ? { kind: "file", path: "@" + m[1] + "/Resources/config/oro/" + m[2] } : null;
  }
  if (anc[0] !== "workflows") return null;
  const onKey = l.key !== null && pos.character >= l.keyCol && pos.character <= l.keyCol + l.keyLen;
  if (onKey && !l.dash && anc.length === 1) return { kind: "workflow", name: l.key, useReferences: true };
  if (onKey && !l.dash && anc.length === 3 && SECTIONS.has(anc[2])) {
    return { kind: "wf.local", section: anc[2], name: l.key, wfs: wfsOf(index, file, anc[1]), useReferences: true };
  }
  const r = refsOf(l, anc);
  const it = r && r.items.find((x) => inside(x, pos));
  if (!it) return null;
  if (r.section === "route") return { kind: "route", id: it.text };
  if (r.section === "datagrid") return index.platformDefs("datagrid", it.text).length ? { kind: "datagrid", name: it.text } : null;
  const wfs = wfsOf(index, file, anc[1]);
  return localDefs(index, wfs, r.section, it.text).length ? { kind: "wf.local", section: r.section, name: it.text, wfs } : null;
}

const known = (index, name) => index.platformDefs("workflow", name).length > 0;

// Workflow names in Twig, PHP and other YAML strings, only where nothing else claims the string.
function stringTarget(lang, text, pos, file, index, base) {
  if (lang === "xml") return null;
  let name = null;
  if (base && base.kind === "maybeService") {
    if (index.service(base.id).length || index.param(base.id).length || index.route(base.id).length) return null;
    name = base.id;
  } else if (!base && (lang === "twig" || lang === "php")) {
    const sc = scalarAt((text.split("\n")[pos.line] || "").replace(/\r$/, ""), pos.character, false);
    if (sc && sc.quoted) name = sc.text;
  }
  return name && known(index, name) ? { kind: "workflow", name } : null;
}

// ---- usages in Twig and PHP ----
function usages(index, text, file) {
  if (!/\.(twig|php)$/.test(file) || !index._platform || !index._platform.has("workflow")) return [];
  const out = [];
  const lines = text.split("\n");
  const re = /(['"])([\w][\w.\-]*)\1/g;
  for (let line = 0; line < lines.length; line++) {
    const l = lines[line];
    if (l.indexOf("'") < 0 && l.indexOf('"') < 0) continue;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(l))) if (known(index, m[2])) out.push({ type: "workflow", id: m[2], line, character: m.index + 1, length: m[2].length });
  }
  return out;
}

// ---- lookups ----
const isWf = (t) => t && t.kind === "workflow";
const isLocal = (t) => t && t.kind === "wf.local";

function definitions(index, t) {
  if (isWf(t)) return index.platformDefs("workflow", t.name);
  if (isLocal(t)) return localDefs(index, t.wfs, t.section, t.name);
  return null;
}

const uniq = (list) => {
  const seen = new Set();
  return list.filter((p) => { const k = p.file + ":" + p.line + ":" + p.character; return !seen.has(k) && seen.add(k); });
};

// A workflow: its parts, the imports that name it, and quoted strings in Twig and PHP.
// A local name: its definitions and uses within the workflow.
async function references(index, t) {
  if (isLocal(t)) return uniq(localDefs(index, t.wfs, t.section, t.name).concat(localUses(index, t.wfs, t.section, t.name)));
  if (!isWf(t)) return null;
  const u = await index.usages();
  return uniq(index.platformDefs("workflow", t.name).concat(index.platformDefs("workflow.ref", t.name),
    u.list.filter((x) => x.type === "workflow" && x.id === t.name)));
}

function hover(index, t) {
  if (isLocal(t)) {
    const defs = localDefs(index, t.wfs, t.section, t.name);
    if (!defs.length) return null;
    const lines = ["**" + LABEL[t.section] + "** `" + t.name + "` of workflow " + t.wfs.map((w) => "`" + w + "`").join(", ")];
    for (const d of defs) lines.push("- `" + rel(index, d.file) + ":" + (d.line + 1) + "` (workflow `" + d.wf + "`)");
    return lines.join("\n");
  }
  if (!isWf(t)) return null;
  const defs = index.platformDefs("workflow", t.name);
  if (!defs.length) return null;
  const lines = ["**workflow** `" + t.name + "`"];
  for (const d of defs) {
    lines.push("- `" + rel(index, d.file) + ":" + (d.line + 1) + "`" + (d.via ? " (imports" + (d.from ? " `" + d.from + "`" : "") + ")" : ""));
  }
  return lines.join("\n");
}

module.exports = { indexFile, fileTarget, stringTarget, usages, definitions, references, hover, isWfFile };
