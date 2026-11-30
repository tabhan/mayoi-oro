// Extension point kept by tabhan-symfony for forks: the OroCommerce /
// OroPlatform behaviour of the shared Symfony server.
"use strict";

const fs = require("fs");
const path = require("path");
const grids = require("./datagrids");
const actions = require("./actions");
const acls = require("./acls");
const workflows = require("./workflows");
const layouts = require("./layouts");
const assets = require("./assets");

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

  // Datagrids (datagrids.js), operations / action groups (actions.js), ACL resources (acls.js) and workflows (workflows.js).
  extraFiles: (index, discovered) => grids.extraFiles(index, discovered).concat(acls.extraFiles(index, discovered))
    .concat(assets.extraFiles(index, discovered)),
  indexFile: (index, file, text) => grids.indexFile(index, file, text).concat(actions.indexFile(index, file, text), acls.indexFile(index, file, text), workflows.indexFile(index, file, text))
    .concat(layouts.indexFile(index, file, text), assets.indexFile(index, file, text)),
  usageFile: grids.usageFile,
  usages: (index, text, file) => grids.usages(index, text, file).concat(actions.usages(index, text, file), acls.usages(index, text, file), workflows.usages(index, text, file)),
  // ACL keys and acls.yml first (the key names the id); then names in actions.yml; grids keep the
  // strings of Twig and PHP over operations. ACL calls (is_granted, isGranted, AclAncestor) come
  // before both: the call says the string is an ACL id.
  // Workflow files first (their keys and names are local to a workflow); workflow names in other
  // strings come last, when nothing else claims them.
  // Layouts (layouts.js, assets.js): what the place in a layout file, theme.yml or jsmodules.yml
  // names comes first; public files and JS modules in other strings come last.
  target: (lang, text, pos, file, index, base) => layouts.fileTarget(lang, text, pos, file, index, base)
    || workflows.fileTarget(lang, text, pos, file, index, base) || acls.target(lang, text, pos, file, index, base)
    || acls.callTarget(lang, text, pos, file, index, base)
    || (actions.isActionsFile(file) && lang === "yaml" ? actions.target(lang, text, pos, file, index, base) : null)
    || grids.target(lang, text, pos, file, index, base) || actions.target(lang, text, pos, file, index, base)
    || workflows.stringTarget(lang, text, pos, file, index, base)
    || layouts.stringTarget(lang, text, pos, file, index, base),
  definitions: first([grids.definitions, actions.definitions, acls.definitions, workflows.definitions, layouts.definitions]),
  references: async (index, t) => (await grids.references(index, t)) || (await actions.references(index, t)) || (await acls.references(index, t))
    || (await workflows.references(index, t))
    || (await layouts.references(index, t)),
  hover: first([grids.hover, actions.hover, acls.hover, workflows.hover, layouts.hover]),
};
