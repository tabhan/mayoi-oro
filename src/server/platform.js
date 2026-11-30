// Extension point kept by tabhan-symfony for forks: the OroCommerce /
// OroPlatform behaviour of the shared Symfony server.
"use strict";

const fs = require("fs");
const path = require("path");
const grids = require("./datagrids");     // datagrids.yml
const actions = require("./actions");     // operations and action groups (actions.yml)
const acls = require("./acls");           // ACL resources (acls.yml, #[Acl])
const workflows = require("./workflows"); // workflows.yml and imported parts
const nav = require("./navigation");      // menus (navigation.yml)
const tags = require("./tags");           // DI-tagged names: '@action' / '@condition' keys, datagrid types
const symbols = require("./symbols");     // oro.json for the Go to Oro Definition command
const api = require("./api");             // api.yml, api_frontend.yml and other api_*.yml
const layouts = require("./layouts");     // layout updates, theme.yml, block themes
const assets = require("./assets");       // jsmodules.yml, assets.yml, bundles/... paths

// Each hook of the Oro features in turn: the first answer wins (lists are joined).
const first = (fn) => (...a) => { for (const f of fn) { const r = f(...a); if (r) return r; } return null; };
const firstAsync = (fn) => async (...a) => { for (const f of fn) { const r = await f(...a); if (r) return r; } return null; };
const all = (fn) => (...a) => [].concat(...fn.map((f) => f(...a) || []));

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

  extraFiles: all([grids.extraFiles, acls.extraFiles, assets.extraFiles]),
  indexFile: (index, file, text) => {
    symbols.watch(index);
    return all([tags.indexFile, grids.indexFile, actions.indexFile, acls.indexFile, workflows.indexFile, nav.indexFile,
      api.indexFile, layouts.indexFile, assets.indexFile])(index, file, text);
  },
  usageFile: grids.usageFile,
  usages: all([grids.usages, actions.usages, acls.usages, workflows.usages, nav.usages]),

  // Order matters: a place whose file says what it means comes first, plain strings last.
  // - api.yml files: a key or value means what the API config says it is.
  // - Menus: names count only in navigation.yml and the Twig menu functions.
  // - '@action' / '@condition' keys and datagrid type values: nothing else means them.
  // - Layout files, theme.yml and jsmodules.yml; then workflow files (names local to a workflow).
  // - ACL keys and calls (is_granted, isGranted, AclAncestor): the call says the string is an ACL id.
  // - Names in actions.yml; grids keep the strings of Twig and PHP over operations.
  // - Workflow names, then public files / JS modules in other strings, when nothing else claims them.
  target: (lang, text, pos, file, index, base) => api.target(lang, text, pos, file, index, base)
    || nav.target(lang, text, pos, file, index)
    || tags.target(lang, text, pos, file, index, base)
    || layouts.fileTarget(lang, text, pos, file, index, base)
    || workflows.fileTarget(lang, text, pos, file, index, base)
    || acls.target(lang, text, pos, file, index, base)
    || acls.callTarget(lang, text, pos, file, index, base)
    || (actions.isActionsFile(file) && lang === "yaml" ? actions.target(lang, text, pos, file, index, base) : null)
    || grids.target(lang, text, pos, file, index, base) || actions.target(lang, text, pos, file, index, base)
    || workflows.stringTarget(lang, text, pos, file, index, base)
    || layouts.stringTarget(lang, text, pos, file, index, base),
  definitions: first([api.definitions, grids.definitions, actions.definitions, acls.definitions, workflows.definitions,
    nav.definitions, tags.definitions, layouts.definitions]),
  references: firstAsync([api.references, grids.references, actions.references, acls.references, workflows.references,
    nav.references, tags.references, layouts.references]),
  hover: first([api.hover, grids.hover, actions.hover, acls.hover, workflows.hover, nav.hover, tags.hover, layouts.hover]),
};
