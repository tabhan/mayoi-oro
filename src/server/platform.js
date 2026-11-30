// Extension point kept by tabhan-symfony for forks: the OroCommerce /
// OroPlatform behaviour of the shared Symfony server.
"use strict";

const fs = require("fs");
const path = require("path");
const grids = require("./datagrids");
const actions = require("./actions");
const acls = require("./acls");
const workflows = require("./workflows");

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
  extraFiles: (index, discovered) => grids.extraFiles(index, discovered).concat(acls.extraFiles(index, discovered)),
  indexFile: (index, file, text) => grids.indexFile(index, file, text).concat(actions.indexFile(index, file, text), acls.indexFile(index, file, text), workflows.indexFile(index, file, text)),
  usageFile: grids.usageFile,
  usages: (index, text, file) => grids.usages(index, text, file).concat(actions.usages(index, text, file), acls.usages(index, text, file), workflows.usages(index, text, file)),
  // ACL keys and acls.yml first (the key names the id); then names in actions.yml; grids keep the
  // strings of Twig and PHP over operations. ACL calls (is_granted, isGranted, AclAncestor) come
  // before both: the call says the string is an ACL id.
  // Workflow files first (their keys and names are local to a workflow); workflow names in other
  // strings come last, when nothing else claims them.
  target: (lang, text, pos, file, index, base) => workflows.fileTarget(lang, text, pos, file, index, base) || acls.target(lang, text, pos, file, index, base)
    || acls.callTarget(lang, text, pos, file, index, base)
    || (actions.isActionsFile(file) && lang === "yaml" ? actions.target(lang, text, pos, file, index, base) : null)
    || grids.target(lang, text, pos, file, index, base) || actions.target(lang, text, pos, file, index, base)
    || workflows.stringTarget(lang, text, pos, file, index, base),
  definitions: first([grids.definitions, actions.definitions, acls.definitions, workflows.definitions]),
  references: async (index, t) => (await grids.references(index, t)) || (await actions.references(index, t)) || (await acls.references(index, t))
    || (await workflows.references(index, t)),
  hover: first([grids.hover, actions.hover, acls.hover, workflows.hover]),
};

// ---- Named config entries: system configuration (sysconfig.js), features (features.js) and the
// smaller Oro config files (oroconfigs.js). Their files and calls come before the hooks above;
// their meanings for other strings (lateTarget) come after everything else.
{
  const prev = Object.assign({}, module.exports);
  const mods = [require("./sysconfig"), require("./features"), require("./oroconfigs")];
  const each = (hook, args) => mods.flatMap((m) => (m[hook] ? m[hook](...args) || [] : []));
  const one = (hook, args) => { for (const m of mods) { const r = m[hook] && m[hook](...args); if (r) return r; } return null; };
  Object.assign(module.exports, {
    extraFiles: (...a) => prev.extraFiles(...a).concat(each("extraFiles", a)),
    indexFile: (...a) => prev.indexFile(...a).concat(each("indexFile", a)),
    usages: (...a) => prev.usages(...a).concat(each("usages", a)),
    target: (...a) => one("target", a) || prev.target(...a) || one("lateTarget", a),
    definitions: (...a) => prev.definitions(...a) || one("definitions", a),
    references: async (...a) => (await prev.references(...a)) || (await mods[0].references(...a)) || mods[2].references(...a),
    hover: (...a) => prev.hover(...a) || one("hover", a),
  });
}
