# mayoi-oro

Mayoi plugin `tabhan-oro` for OroCommerce / OroPlatform projects. It is a **fork of `tabhan-symfony`** (repo
`tabhan/mayoi-symfony`, `/opt/projects/mayoi-symfony`), which is itself a fork of `tabhan-php`
(`/opt/projects/mayoi-php`). Users install tabhan-oro alone (Mayoi runs one language server per language, so the
three plugins cannot be installed together).

## Fork model (decided 2026-11-30)

- Not started yet: the repo holds only this file. First step: add `tabhan/mayoi-symfony` as remote `upstream`,
  `git merge --allow-unrelated-histories upstream/develop` (keep this CLAUDE.md), then change only:
  `plugin.json` (name `tabhan-oro`, displayName, description, version `0.1.0-dev`, every contribution id
  `tabhan-oro.*`, storagePath default `.mayoi/tabhan-oro`), `plugin/id.mjs` (PREFIX), `src/server/platform.js`,
  tests and README. Run `node scripts/build.mjs`; `npm test` must pass.
- `src/server/platform.js` is the extension point tabhan-symfony keeps for forks. First Oro feature:
  `loaderFiles(index, imp)` returns, for an import with `imp.kind === "oro_auto"` (and `oro_expose`), every bundle's
  `Resources/config/oro/routing.yml` (`index.bundles[].dir`), as Oro's `OroAutoLoader` does
  (`vendor/oro/platform/src/Oro/Bundle/DistributionBundle/Routing/`). buckman's `config/routing.yml` has the
  `oro_auto` import; with it, routes of Oro and buckman bundles (~1600) come back.
- Merge tabhan-symfony changes with `git fetch upstream && git merge upstream/develop`; keep shared files close to
  upstream. Features that are generic Symfony go to tabhan-symfony first, then merge here.

## Scope

## Scope (prioritize with the user after the routing step)

Reference point: the OroCommerce plugin on the JetBrains Marketplace for PhpStorm. It is a Java/IntelliJ plugin and
cannot be reused; use it only as a feature list. Candidate features:

- Navigation from Oro YAML configs (`Resources/config/oro/*.yml`: datagrids, actions/operations, workflows, api,
  navigation, acls, layouts, `entity_extend.yml`) to PHP classes, services and templates.
- Names of classes, service ids, datagrids and operations inside those YAML files (not via LSP completion, which
  does not work in Mayoi 0.23.5; see below).
- (Deferred by the user 2026-11-30: console commands.) Commands for common Oro console tasks (`oro:migration:load`, `oro:entity-extend:update`,
  `oro:platform:update`, cache warmup, message queue consumer).
- Bundle-aware navigation (`Resources/views`, `Resources/public`, layout themes, `jsmodules.yml`).

Prioritize with the user before building; ship small features one at a time. Reuse what tabhan-php and
tabhan-symfony already provide instead of duplicating it.

## JavaScript (decided 2026-12-01)

- Server `tabhan-oro.javascript` comes from tabhan-symfony (proxy in front of typescript-language-server, own
  server without it). Oro's part is in `src/server/platform.js`: `jsModule` (-> `assets.jsModule`: aliases, bundle
  public folders, loader prefixes; relative names are left to Node's rules) and, for `lang === "javascript"`,
  `target` reads only `routing.generate('route')` (`assets.jsTarget`); no other Oro name is guessed in JS code.
- Not done: following an imported identifier into the Oro module (tsserver stops at the import line), `map`
  replacements of jsmodules.yml, a generated jsconfig.json with `paths`.
- The resolver (~110 KB per server) is passed as arguments of 24,000 characters that a one-line script joins
  (tabhan-symfony's `scripts/build.mjs`): Linux allows one argument 128 KiB. test/manifest.test.mjs keeps every
  argument under 32 KB.

## Decided 2026-12-01

- Go to Oro Definition ⌘; is the only search. Types read on demand and kept out of "All types": **PHP class**
  (`classes.json`, from tabhan-symfony) and **translation** (`translations.json`, `src/server/translations.js`).
  A missing index file is built first (tabhan-symfony's `indexFiles`: reindex trigger, else the server script's
  `index` mode through `plugin/launch.mjs`).
- Rebuild Index ⇧⌘; / Ctrl+Shift+; comes from tabhan-symfony (trigger file `reindex` in the storage folder).
- Translations: keys of `Resources/translations/<domain>.<locale>.yml` and `translations/` are platform defs of
  kind `trans`; a known key in YAML/Twig/PHP/JS/HTML strings is a target when nothing else claims it; the domain
  comes from the place (Twig/PHP argument, workflows files, validators, JS domains), with a fallback to any domain.
  JS domains are `oro_translation.js_translation.domains` (default `jsmessages`, `validators`; no bundle of
  OroCommerce 7.0 adds `workflows`).
- `tabhan-oro.html` language server (mode `html` of the shared server) for underscore templates: translation keys
  only.
- Install prompt for missing language servers comes from tabhan-php (`requirePrograms`), typescript-language-server
  added by tabhan-symfony.

- Bundle-aware navigation (decided 2026-12-01; scope item C). Generic parts live in tabhan-symfony (first line of
  a Twig file = the file: override ↔ original, uses incl. controllers; `#[Template]` without a name;
  `'@XBundle/...'` in PHP; `bundles.json` / `templates.json`; hooks `hoverMore` / `referencesMore`). Oro parts:
  `src/server/bundles.js` (`#[Layout]` → `layouts/<theme>/<route>/` folders and back from `layout:`; `bundles/...`
  in PHP; hover on a bundle's class; widget container templates of `TemplateListener`, target `tpl.containers`)
  and `src/server/entities.js` (platform kind `entity.use`: every class name of `Resources/config/oro/**.yml`
  except the files api.js, oroconfigs.js and acls.js index; joined with `api.*`, `search.entity` and ACL `cls` for
  the hover and references of a class name or declaration). Oro 7 facts checked in buckman: Symfony's `#[Template]`
  requires a name; Twig overrides are `templates/bundles/` only (no `@!` use in Oro, no bundle inheritance); layout
  folders come from `ThemePathProvider` (theme, action, route_name).
- Search box types `bundle` and `template` read `bundles.json` and `templates.json`; both are part of All types
  (8,100 rows on buckman). The Go to Template / Go to Bundle commands of tabhan-symfony are disposed of.

## Editor-side cost (decided 2026-12-01)

- moejs is an interpreter with a 10 s watchdog and a 256 MiB limit: the plugin never loops over a large list. The
  servers write `classes.items.json` and `translations.items.json` (pick items as JSON); `plugin/pick.mjs`
  `pickLarge` hands them to `window.pick` without the prelude's per-item copies; items are cached per file mtime.
- ⌘; shows the type box before reading anything (counts come from folder storage, `oroSymbolCounts`); each type
  reads only its own index file (`SOURCES` in `plugin/oro-items.mjs`).
- Timings of every search go to the plugin log (`index: …`, `Go to Class: …`, `Open File: …`).

## Server speed (decided 2026-12-01, after an audit)

The shared rules are in tabhan-symfony's CLAUDE.md ("Server speed and failures") and its `test/robust.test.mjs`;
`test/oro-robust.test.mjs` holds the Oro ones. For an Oro module:

- No lookup reads files per request. Names in the values of config files go through the usage scan
  (`platform.usageIndexed`; `translations.configUses`, `sysconfig.configUses`) and are asked with
  `(await index.usages()).of(type, id)`. A usage may depend on the file's text and on the names the index defines,
  on nothing else (the scan keeps it per file until `index.namesGen` changes).
- The index updates its maps in place: keep a derived list on `index._platform` (a new map with every change of the
  platform's entries; `workflows.graph`, `entities.aclsOf`) or on `index.platformGen(kind)`, never on an inner map.
- `symbols.afterIndex` runs in one server of a folder (the lease), is async, and makes each file only when
  `platformGen` of its kinds changed.
- Files are read with `readText` of `files.js` (2 MB cap); line scans skip lines over `MAX_LINE`; a pattern has no
  two adjacent quantifiers that match the same characters (the translation-key pattern ran 7 s on 80 KB).
- Measured on buckman, before → after: first real answer with six servers starting 5.8 s → 2.0 s (one server from
  the parse cache: 0.85 s); PHP hover while the index builds 2.7 s → 8 ms; translation-key references warm
  250–370 ms → 1–12 ms, cold 2.5 s → 1.7 s; hover after 100 edits 20.5 s → 0.15 s; hover after 4 s idle 90–290 ms →
  3 ms; hover during Rebuild Index 3.1 s → under 50 ms; memory of six servers 2.2 GB → 1.2 GB.

## README

- Prerequisites, then `mayoi plugin install tabhan/mayoi-oro`. Says it includes tabhan-symfony's and tabhan-php's
  features and must not be installed together with either (remove them first).

## Workflow

- Read first: `/opt/projects/mayoi/docs/PLUGINS.md`, `/opt/projects/mayoi/docs/PLUGINS-DESIGN.md`, built-in examples in
  `/opt/projects/mayoi/plugins/`, `/opt/projects/mayoi-php` and `/opt/projects/mayoi-symfony`.
- Do not fork or modify Mayoi (`/opt/projects/mayoi`, upstream `sorrycc/Mayoi`).
- Develop with `mayoi plugin dev` from the repo root where possible; check **Plugins → Show Plugin Log**.
- Test project: `/opt/projects/buckman` (OroCommerce 7.0).

## Conventions (decided while building tabhan-php)

- Naming: repo `mayoi-<x>`, plugin `name` `tabhan-<x>`. Contribution ids (commands, servers, icon themes) must start
  with `tabhan-<x>.` (Mayoi validates this).
- Per-project data goes in `<root>/.mayoi/tabhan-<x>/`, added once to the Git exclude file
  (`git rev-parse --git-path info/exclude`; worktree-safe). Never under `.mayoi/plugins/` (reserved by Mayoi).
- Branches: `main` (GitHub default) holds releases only; day-to-day commits go to `develop`. Mayoi has no
  "latest release": `mayoi plugin install`/`update` without a ref take the default branch's head, so keeping `main`
  at the last release makes plain installs follow releases.
- Release: fast-forward `develop` into `main`, bump `version` in `plugin.json`, tag `vX.Y.Z`, push both branches
  and the tag. The user tests from `develop` or `main` before a tag.
- `develop` carries the next version with `-dev` (e.g. `0.2.0-dev`) so installs from it are told apart from releases.
- The user has authorized pushing to this repo's GitHub remote ("改了就push").
- Dependency direction: a plugin may know the plugins below it, never the ones above it, in code and docs.

## Mayoi facts learned (verify against `/opt/projects/mayoi` before relying on them)

- The user runs Mayoi 0.23.5 on macOS and opens projects over SSH on this Linux host (`/opt/projects/...`).
  `/opt/projects/mayoi` is newer than 0.23.5: check `git tag --contains <commit>` before using a feature.
  Plugin icon themes (`iconThemes`) only exist after 0.23.6.
- SSH folders must work. A language server or helper runs on the folder's machine: use `resolve` (runs there), not
  `localResolve` (local only). `resolve` stdin is `{root, settings}` with explicitly stored settings only (no
  defaults); its output can set `env` and `configuration` (answers `workspace/configuration`, nested by section).
- Mayoi's PATH often lacks nvm's node (non-interactive SSH shell). tabhan-php solves this with a `sh -c` launcher
  that finds node via PATH, `nvm.sh` under bash, `~/.nvm/alias/default`, volta/fnm/asdf, then runs `node -e`:
  see `/opt/projects/mayoi-php/src/launch.sh` and `scripts/build.mjs`. Reuse that pattern. Strings in `command`,
  `args` and `initializationOptions` must not contain a dollar-brace sequence (Mayoi substitutes settings there).
- `install` (the install hint) needs Mayoi >= 0.23.0; it shows when the server program is missing.
- LSP completion did not work in Mayoi 0.23.5 with Intelephense ("No completion here") although the server
  returns items; Mayoi's completion is a picker, never auto-triggers, and drops `additionalTextEdits`. Do not
  build features on LSP completion.
- Diagnostics show only as underlines, the status-bar count and **Show Problems**: no scrollbar marks, no file-tree
  colouring. No progress UI for language servers (server logs go to **Plugins → Show Plugin Log**).
- `mayoi plugin install` takes one source per call.
- One language server per language (`serverContrib(languageOf(d))`); `.yml`/`.yaml` are `yaml`, `.xml` is `xml`.
- Linux allows one argument 128 KiB (`MAX_ARG_STRLEN`): the resolver comes in several arguments (see above).
- Windows local folders (decided 2026-12-01; not observed on a real Windows host), all from tabhan-symfony: every
  server has `localResolve: node src/local/<mode>.cjs` (generated by `scripts/build.mjs`; SSH keeps the `sh`
  `resolve`), commands run scripts through `runner` (`plugin/node.mjs`: sh, else `node -e`, a long script on stdin),
  and `LIST_NODE` is the node twin of the listing script. Oro adds nothing of its own to this.
- Mayoi gives hover, definition and references 5 s, then sends `$/cancelRequest`; it debounces edits 300 ms into one
  full-text `didChange`; it does not restart a server that ended (`cmd/mayoi/lsp.go`).
- JS plugins run in moejs (no Node, no `require`); npm deps are bundled with `mayoi plugin pack`. JS plugins cannot
  see LSP messages.
- Limitations are documented in the README; do not file upstream issues unless the user asks.

## Testing

- Automated: `npm test` with `node --test` (manifest checks, unit tests of any resolver/script, and smoke tests that
  drive the real server or tool with a plain client). See `/opt/projects/mayoi-php/test/`.
- Manual: after pushing, give the user a numbered, step-by-step editor checklist with expected results; the user
  tests on a real project (e.g. `/opt/projects/buckman`) through Mayoi over SSH.

## Commits

- One imperative subject line of 72 characters or fewer; detail in a short body.
