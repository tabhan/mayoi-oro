// Extension point kept by tabhan-symfony for forks: the OroCommerce /
// OroPlatform behaviour of the shared Symfony server.
"use strict";

const fs = require("fs");
const path = require("path");
const grids = require("./datagrids");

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

  // Datagrids (see datagrids.js).
  extraFiles: grids.extraFiles,
  indexFile: grids.indexFile,
  usageFile: grids.usageFile,
  usages: grids.usages,
  target: grids.target,
  definitions: grids.definitions,
  references: grids.references,
  hover: grids.hover,
};
