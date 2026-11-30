// Oro features (Resources/config/oro/features.yml): definitions, the names a feature lists, and
// the places that name a feature. Platform kinds: "feature" (a key under features:, with its
// toggle) and "feature.ref"; the lists of a feature also give "config.ref", "config.group.ref",
// "operation.ref", "process.ref", "placeholder.item.ref" and "dashboard.widget.ref".
//
// A feature is named by: dependencies in features.yml; Twig feature_enabled('x'); PHP and layout
// expressions isFeatureEnabled('x'); and in YAML `feature: x` (the oro_featuretoggle.feature tag,
// '@feature_enabled': {feature: x}), '@feature_enabled': x and calls: [addFeature, [x]].
"use strict";
const { oroName, read, listed, def, ref, onKey, hit, lineAt, scan, scanText, known, has, NAME } = require("./oroconfigs");

const CALL = /\b(?:feature_enabled|isFeatureEnabled)\(\s*['"]([\w.\-]+)/g;
const YAML = /(?:(?<![\w.])feature\s*:\s*|\baddFeature['"]?\s*,\s*\[\s*|@feature_enabled['"]?\s*:\s*|\bisFeatureEnabled\(\s*)['"]?([\w.\-]+)/g;
const HINT = /feature_enabled|FeatureEnabled|addFeature|\bfeature\s*:/;
const WORDS = new Set(["true", "false", "null"]);

// What the items of a feature's lists name. entities and api_resources are classes already;
// commands, cron_jobs, mq_topics, navigation_items and sidebar_widgets are not followed.
const LISTS = { dependencies: "feature", routes: "route", operations: "operation", workflows: "workflow", datagrids: "datagrid",
  processes: "process", placeholder_items: "placeholder.item", dashboard_widgets: "dashboard.widget", toggle: "config", configuration: "config" };
const REFS = new Set(["feature", "operation", "process", "placeholder.item", "dashboard.widget"]);

const isFeatures = (file, text) => oroName(file) === "features" && /^features\s*:/m.test(text);

function indexFile(index, file, text) {
  if (/\.php$/.test(file)) return scanText(text, /FeatureEnabled/, CALL).map((x) => Object.assign({ kind: "feature.ref" }, x));
  if (!/\.ya?ml$/.test(file)) return [];
  if (!isFeatures(file, text)) {
    return scanText(text, HINT, YAML).filter((x) => !WORDS.has(x.name)).map((x) => Object.assign({ kind: "feature.ref" }, x));
  }
  const { ls, ancs } = read(text);
  const out = [];
  let cur = null;
  ls.forEach((l, i) => {
    const a = ancs[i];
    if (a[0] !== "features") return;
    if (l.key !== null && !l.dash && a.length === 1) { cur = def("feature", l); out.push(cur); return; }
    const lst = listed(l, a);
    const kind = lst && lst.depth === 2 && LISTS[lst.key];
    if (!kind) return;
    for (const it of lst.items) {
      if (kind === "config") {
        out.push(ref(it.text.includes(".") ? "config.ref" : "config.group.ref", it, l.line));
        if (lst.key === "toggle" && cur) { cur.toggle = it.text; cur.info = "toggle `" + it.text + "`"; }
      } else if (REFS.has(kind)) out.push(ref(kind + ".ref", it, l.line));
    }
  });
  return out;
}

// Uses in Twig, the project's PHP and layout YAML (the lazy scan); only known features.
function usages(index, text, file) {
  if (!has(index, "feature")) return [];
  const list = /\.ya?ml$/.test(file) ? scanText(text, HINT, YAML) : scanText(text, /eature_enabled|FeatureEnabled/, CALL);
  return list.filter((x) => known(index, "feature", x.name)).map((x) => ({ type: "feature", id: x.name, line: x.line, character: x.character, length: x.length }));
}

// features.yml: a feature's key (lists its uses) and the names its lists hold.
function inFile(text, pos, index) {
  const { ls, ancs } = read(text);
  const idx = ls.findIndex((l) => l.line === pos.line);
  const l = ls[idx], a = ancs[idx];
  if (!l || a[0] !== "features") return null;
  if (!l.dash && a.length === 1 && onKey(l, pos)) return { kind: "feature", name: l.key, useReferences: true };
  const lst = listed(l, a);
  const kind = lst && lst.depth === 2 && LISTS[lst.key];
  const it = kind ? hit(lst.items, pos) : null;
  if (!it || !NAME.test(it.text)) return null;
  if (kind === "route") return { kind, id: it.text };
  // configuration: lists fields and groups of the system configuration.
  if (kind === "config") return { kind: known(index, "config.group", it.text) && !it.text.includes(".") ? "config.group" : "config", name: it.text };
  return { kind, name: it.text };
}

function target(lang, text, pos, file, index) {
  if (lang === "xml") return null;
  if (lang === "yaml" && isFeatures(file, text)) return inFile(text, pos, index);
  const x = hit(scan(lang === "yaml" ? YAML : CALL, lineAt(text, pos)), pos);
  return x && known(index, "feature", x.text) ? { kind: "feature", name: x.text } : null;
}

// Definitions, references and hover of a feature are the shared ones of oroconfigs.js.
module.exports = { indexFile, usages, target };
