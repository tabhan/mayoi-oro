// Extension point kept by tabhan-symfony for forks: the OroCommerce /
// OroPlatform behaviour of the shared Symfony server.
"use strict";

const fs = require("fs");
const path = require("path");
const grids = require("./datagrids");
const actions = require("./actions");

// Each hook of the Oro features in turn: the first answer wins (lists are joined).
const first = (fn) => (...a) => { for (const f of fn) { const r = f(...a); if (r) return r; } return null; };

// Oro's routing loaders (DistributionBundle\Routing\OroAutoLoader and
// OroExposeLoader) load this file from every bundle.
const ORO_LOADERS = new Set(["oro_auto", "oro_expose"]);
const BUNDLE_ROUTING = path.join("Resources", "config", "oro", "routing.yml");

module.exports = {
  // Routing files a custom loader type loads for an import, as absolute paths:
  // imp is {resource, kind (the import's type), prefix, namePrefix, file}.
  loaderFiles(index, imp) {
    if (!ORO_LOADERS.has(imp.kind)) return [];
    const out = [];
    for (const b of index.bundles || []) {
      const f = path.join(b.dir, BUNDLE_ROUTING);
      if (index.files.has(f) || fs.existsSync(f)) out.push(f);
    }
    return out;
  },

  // Datagrids (datagrids.js) and operations / action groups (actions.js).
  extraFiles: grids.extraFiles,
  indexFile: (index, file, text) => grids.indexFile(index, file, text).concat(actions.indexFile(index, file, text)),
  usageFile: grids.usageFile,
  usages: (index, text, file) => grids.usages(index, text, file).concat(actions.usages(index, text, file)),
  // Names in actions.yml first; grids keep the strings of Twig and PHP over operations.
  target: (lang, text, pos, file, index, base) => (actions.isActionsFile(file) && lang === "yaml" ? actions.target(lang, text, pos, file, index, base) : null)
    || grids.target(lang, text, pos, file, index, base) || actions.target(lang, text, pos, file, index, base),
  definitions: first([grids.definitions, actions.definitions]),
  references: async (index, t) => (await grids.references(index, t)) || actions.references(index, t),
  hover: first([grids.hover, actions.hover]),
};
