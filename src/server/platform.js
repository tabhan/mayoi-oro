// Extension point for plugins forked from this one (a platform built on
// Symfony). Symfony itself has none of these: a fork replaces this file only.
"use strict";

module.exports = {
  // Routing files a custom loader type loads for an import, as absolute paths:
  // imp is {resource, kind (the import's type), prefix, namePrefix, file}.
  loaderFiles(index, imp) { void index; void imp; return []; },
};
