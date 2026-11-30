// Extension point for plugins forked from this one (a platform built on
// Symfony). Symfony itself has none of these: a fork replaces this file only.
// Every hook may return nothing; the stub does.
//
// A "place" is {file, line, character, length} (0-based line and character).
// A platform target is any {kind, ...} object; the platform's own kinds are
// resolved by its definitions/references/hover hooks only.
"use strict";

module.exports = {
  // Routing files a custom loader type loads for an import, as absolute paths:
  // imp is {resource, kind (the import's type), prefix, namePrefix, file}.
  loaderFiles(index, imp) { void index; void imp; return []; },

  // Called about a second after the index changed, in the one server of a folder that writes
  // the side files, with the storage folder: a place to write files a plugin command reads.
  // May be async and should not block: it runs beside the requests. force: write everything
  // again (Rebuild Index). index.platformGen(kind) tells whether a kind's entries changed.
  afterIndex(index, dir, force) { void index; void dir; void force; },

  // More files to index, as absolute paths (config files outside the config
  // folders). discovered is {bundles, files}.
  extraFiles(index, discovered) { void index; void discovered; return []; },

  // Named definitions or references a platform reads from an indexed config
  // file: [{kind, name, line, character, length, ...}]. Kept per file and
  // read again when the file changes; index.platformDefs(kind, name) lists them.
  indexFile(index, file, text) { void index; void file; void text; return []; },

  // Whether the lazy usage scan (templates, routes) also reads this file,
  // beyond *.twig and *.php.
  usageFile(file) { void file; return false; },

  // Whether the usage scan also reads this indexed config file (the indexed PHP files it
  // reads anyway): a platform's names in the values of config files.
  usageIndexed(file) { void file; return false; },

  // More folders the usage scan walks (it reads their *.twig, *.php and usageFile files),
  // beyond the template folders and the project's src/.
  usageDirs(index) { void index; return []; },

  // Usages in a file of the usage scan: [{type, id, line, character, length}].
  // They join index.usages().list next to templates and routes; index.usages().of(type, id)
  // lists those of one name. The scan keeps them per file until the file changes, or until
  // the names the index defines change (index.namesGen): they may depend on those names only.
  usages(index, text, file) { void index; void text; void file; return []; },

  // The target under the cursor, after the default logic: lang is yaml, xml,
  // php, twig, javascript or html, base the default target (or null; always null for html). Returns a target that
  // replaces it, or nothing to keep it. For javascript it is first called while
  // the index may still be building and must find its targets from the text.
  target(lang, text, pos, file, index, base) { void lang; void text; void pos; void file; void index; void base; return null; },

  // Places for a platform target (definitions), or null when it is not the
  // platform's. A target with useReferences: true gets references instead.
  definitions(index, target, file) { void index; void target; void file; return null; },

  // Places that use a platform target (may be async), or null.
  references(index, target) { void index; void target; return null; },

  // The file of a JavaScript module name the platform's bundler resolves in
  // its own way (aliases, public folders), as an absolute path, or null to
  // leave it to Node's rules. fromFile is the importing file. Other strings of
  // a JavaScript file reach target() with lang "javascript" and base null.
  jsModule(index, name, fromFile) { void index; void name; void fromFile; return null; },

  // Markdown hover text for a platform target, or null.
  hover(index, target) { void index; void target; return null; },

  // What the platform adds to the default answers for a target of the default kinds (a class,
  // a class declaration, a template ...): Markdown appended to the hover (alone when there is
  // none), and more places for Find References (may be async). null for nothing.
  hoverMore(index, target, file) { void index; void target; void file; return null; },
  referencesMore(index, target) { void index; void target; return null; },
};
