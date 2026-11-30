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
const noRouting = new WeakMap(); // index.bundles -> the routing files that do not exist

module.exports = {
  // Routing files a custom loader type loads for an import, as absolute paths:
  // imp is {resource, kind (the import's type), prefix, namePrefix, file}.
  loaderFiles(index, imp) {
    if (!ORO_LOADERS.has(imp.kind)) return [];
    const out = [];
    // Asked for every import on every change of the routes: the bundles without the file are
    // remembered. A file added later is found as an indexed file.
    const bundles = index.bundles || [];
    if (!noRouting.has(bundles)) noRouting.set(bundles, new Set());
    const none = noRouting.get(bundles);
    for (const b of bundles) {
      const f = path.join(b.dir, BUNDLE_ROUTING);
      if (index.files.has(f)) out.push(f);
      else if (!none.has(f)) { if (fs.existsSync(f)) out.push(f); else none.add(f); }
    }
    return out;
  },

  extraFiles: all([grids.extraFiles, acls.extraFiles, assets.extraFiles]),
  indexFile: all([tags.indexFile, grids.indexFile, actions.indexFile, acls.indexFile, workflows.indexFile, nav.indexFile,
    api.indexFile, layouts.indexFile, assets.indexFile]),
  afterIndex: symbols.afterIndex,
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

// ---- Translations (translations.js): keys of the translation files, and the strings that are
// known keys wherever nothing above claims them. JavaScript and HTML templates (underscore
// templates of Resources/public) translate with __('key') in the JavaScript domains.
const trans = require("./translations");
{
  const prev = Object.assign({}, module.exports);
  Object.assign(module.exports, {
    extraFiles: (...a) => prev.extraFiles(...a).concat(trans.extraFiles(...a)),
    indexFile: (...a) => prev.indexFile(...a).concat(trans.indexFile(...a)),
    usageFile: (f) => prev.usageFile(f) || trans.usageFile(f),
    usageDirs: trans.usageDirs,
    // The values of the indexed config files name translation keys and configuration fields: the
    // usage scan reads those files for these two only (the other names of config files are
    // indexed with the file).
    usageIndexed: (f) => /\.(ya?ml|xml)$/.test(f) && !trans.fileInfo(f),
    usages: (index, text, file) => {
      const scanned = /\.(twig|php)$/.test(file) || prev.usageFile(file) || trans.usageFile(file);
      const out = scanned ? prev.usages(index, text, file).concat(trans.usages(index, text, file)) : [];
      if (!/\.(ya?ml|xml)$/.test(file) || !index.files || !index.files.has(file)) return out;
      return out.concat(trans.configUses(index, text, file), require("./sysconfig").configUses(index, text, file));
    },
    target: (lang, text, pos, file, index, base) => (lang === "html" || lang === "yaml" && trans.fileInfo(file)
      ? trans.target(lang, text, pos, file, index, base)
      : prev.target(lang, text, pos, file, index, base) || trans.target(lang, text, pos, file, index, base)),
    definitions: (...a) => prev.definitions(...a) || trans.definitions(...a),
    references: async (...a) => (await prev.references(...a)) || trans.references(...a),
    hover: (...a) => prev.hover(...a) || trans.hover(...a),
  });
}

// ---- JavaScript files: module names open as Oro's webpack config resolves them (jsModule); of the
// other strings only routing.generate('route') and __('translation.key') are read, so that no
// config name is guessed in code.
{
  const target = module.exports.target;
  Object.assign(module.exports, {
    jsModule: (index, name) => assets.jsModule(index, name),
    target: (lang, text, pos, ...rest) => (lang === "javascript" ? assets.jsTarget(text, pos) || trans.target(lang, text, pos, ...rest)
      : target(lang, text, pos, ...rest)),
  });
}

// ---- Bundles (bundles.js): #[Layout] and the layout folder of a route, public files in PHP,
// a bundle's class, widget container templates; and the places that configure a class
// (entities.js), added to the hover and references of class names and declarations.
{
  const bundles = require("./bundles"), entities = require("./entities");
  const prev = Object.assign({}, module.exports);
  // The hovers of other modules for a class (an API entity, a search entity) get the rest too.
  const shown = (t) => (t.kind === "api.entity" ? ["API"] : t.kind === "class" && t.search ? ["search", "website search"] : null);
  Object.assign(module.exports, {
    indexFile: (...a) => prev.indexFile(...a).concat(entities.indexFile(...a)),
    target: (lang, text, pos, file, index, base) => prev.target(lang, text, pos, file, index, base)
      || bundles.target(lang, text, pos, file, index, base),
    definitions: (...a) => prev.definitions(...a) || bundles.definitions(...a),
    references: async (...a) => (await prev.references(...a)) || bundles.references(...a),
    hover: (index, t) => {
      const v = prev.hover(index, t) || bundles.hover(index, t);
      const more = v && t && shown(t) ? entities.hover(index, { kind: "class", name: t.name }, shown(t)) : null;
      return more ? v + "\n\n" + more : v;
    },
    hoverMore: (index, t, file) => [entities.hover(index, t), bundles.hoverMore(index, t, file)].filter(Boolean).join("\n\n") || null,
    referencesMore: async (index, t) => entities.references(index, t) || bundles.referencesMore(index, t),
  });
}
