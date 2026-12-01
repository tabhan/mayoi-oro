// js.json: what a JavaScript/TypeScript plugin needs from this one to follow module names
// (see CLAUDE.md, "Files other plugins read"). Symfony itself knows only its bundles and the
// public folder; a platform adds aliases and translation domains through platform.jsData.
"use strict";
const fs = require("fs");
const path = require("path");
const platform = require("./platform");

// The short name `assets:install` gives a bundle's folder under public/bundles/: its class
// name in lower case without the Bundle suffix (AcmeFooBundle -> acmefoo).
function shortName(bundleName) {
  return bundleName.toLowerCase().replace(/bundle$/, "");
}

function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } }

// {v, bundles: {short name: absolute directory}, publicDir, aliases, jsDomains}. Keys are sorted so
// that the text only changes with the content; of two bundles with one short name the first (in the
// order of the index) is kept.
async function build(index) {
  const bundles = {};
  for (const b of index.bundles) {
    const k = shortName(b.name);
    if (k && !Object.prototype.hasOwnProperty.call(bundles, k)) bundles[k] = b.dir;
  }
  const pub = ["public", "web"].map((d) => path.join(index.root, d)).find(isDir);
  let data = { v: 1, bundles, publicDir: pub || null, aliases: [], jsDomains: [] };
  const more = platform.jsData ? await platform.jsData(index) : null;
  if (more) data = Object.assign(data, more, { v: 1 });
  const sorted = {};
  for (const k of Object.keys(data.bundles).sort()) sorted[k] = data.bundles[k];
  data.bundles = sorted;
  return data;
}

module.exports = { build, shortName };
