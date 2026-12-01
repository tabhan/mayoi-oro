# mayoi-php

Mayoi plugin that gives PHP files Go to Definition, hover, references, diagnostics, symbols and
formatting through the **Intelephense** language server.

## Scope

Decided requirements (see README for user-facing detail):

- Plugin name `tabhan-php` (repo stays `mayoi-php`).
- Language server for `php` via `resolve` running `node -e <src/resolve.js>` (embedded into `plugin.json` by
  `scripts/build.mjs`) for SSH folders, plus `localResolve: node src/resolve.js` for local folders (decided
  2026-12-01: Windows has no `sh`; `src/package.json` keeps `.js` CommonJS). `localResolve` alone would break SSH.
- Windows (local folders): the plugin's own scripts go through `plugin/node.mjs` `createRunner`: `sh` first, and when
  `process.run` cannot start it, `node -e` (PATH, then nvm-windows / installer folders found with `cmd /c echo
  %VAR%`); the listing has a node twin (`LIST_NODE`). Keep both in step; `test/windows.test.mjs` compares them.
- Install hint `npm install -g intelephense`. No bundling, no auto-install.
- Settings: `path`, `args`, `licenceKey` (initializationOptions), `maxFileSize` (MB, default 5), `phpVersion`,
  `useGitignore`, `excludes`, `storagePath`, `autoExcludeCache`, `maxMemory`. Server settings go through the
  resolver's `configuration` (answers `workspace/configuration`).
- Excludes: Intelephense defaults + what git ignores (`git ls-files --others --ignored --exclude-standard
  --directory`) + user `excludes`. The Composer vendor dir (`COMPOSER_VENDOR_DIR`, `config.vendor-dir`, `vendor`)
  is never excluded. No composer-autoload mode.
- Index cache in `<root>/.mayoi/tabhan-php/`, added once to the git exclude file (`git rev-parse --git-path
  info/exclude`). Never `.mayoi/plugins/` (reserved by Mayoi for project plugins).
- Free tier only by default. Free: completion, hover, definition, references, diagnostics, symbols, formatting,
  signature help. Paid (do not rely on): rename, go to implementation/type definition, code actions.
- Completion is out of scope (decided 2026-11-30): Mayoi 0.23.5 showed "No completion here" although
  Intelephense returns items to a plain LSP client; not investigated further. Do not claim or test it.
- Open File (incl. vendor) ⌘⌥P (decided 2026-11-30; Open PHP Class was dropped): a JS plugin (`plugin/main.ts`,
  helpers in `plugin/files.mjs`) lists Git's files + the vendor dir with a sh script via `process.run` on the folder's
  machine and shows `window.pick` with the whole relative path as label (Mayoi scores labels as paths, base name
  first; a "name dir" label ranks wrong). Filtering is Mayoi's, so no debounce is possible. The script prints the pick items as JSON (sorted, excludes applied there) so the plugin never loops over 100k files in moejs; `plugin/pick.mjs` `pickLarge` hands such a list to `window.pick` without the prelude's two `items.map` copies. Vendor files are relisted only when composer.lock / installed.json change; the list is prefetched in Composer projects. ⌘P/⌘N are Mayoi's (plugins only get free keys); README shows the
  keybindings.json override. `openFileExcludes` setting.
- Not in scope: anything framework-specific or non-PHP (Twig, YAML, ...). This plugin knows no framework, and its
  docs never mention plugins built on top of it.
- Tests: `npm test` (manifest, resolver, Intelephense smoke). Editor behaviour is checked manually by the user.

## Done when

- On a large real-world project (large `vendor/`, e.g. `/opt/projects/buckman`), definition, hover and diagnostics work, and indexing
  finishes without Mayoi's plugin limits stopping it. Note the indexing time and memory in the README.
- Opening a PHP file with Intelephense missing shows the install hint.
- The README documents prerequisites (Node, intelephense), settings and the three-plugin install block.

## Shared context

- Mayoi is a Go code editor; its source is at `/opt/projects/mayoi` (upstream `sorrycc/Mayoi`). Do not fork or modify
  it. If the plugin API lacks something, document the limitation in the README (do not file upstream issues unless
  the user asks).
- Read before working: `/opt/projects/mayoi/docs/PLUGINS.md` (user and author docs) and
  `/opt/projects/mayoi/docs/PLUGINS-DESIGN.md` (API and contribution points). Built-in examples:
  `/opt/projects/mayoi/plugins/`.
- The user runs Mayoi 0.23.5 on macOS and opens projects over SSH on this Linux host. `/opt/projects/mayoi` is newer
  than 0.23.5: check `git tag --contains <commit>` before relying on a feature.

## Workflow

- Develop with `mayoi plugin dev` from the repo root; it reloads on save.
- Test against a real project, checking the feature in the editor, not only that the manifest loads.
- Check plugin errors under **Plugins → Show Plugin Log**.
- Branches: `main` (GitHub default) holds releases only; day-to-day commits go to `develop`. Mayoi has no
  "latest release": `mayoi plugin install`/`update` without a ref take the default branch's head, so keeping
  `main` at the last release makes plain installs follow releases. Same rule for all three plugins.
- Release: merge `develop` into `main` (fast-forward), bump `version` in `plugin.json`, tag `vX.Y.Z`, push both.
- Ask before creating the GitHub repo or pushing.

## Commits

- One imperative subject line of 72 characters or fewer; detail in a short body.

## README

- Lists prerequisites (Mayoi version, Node, intelephense), install, settings, and known Mayoi limitations.
- Mentions no other plugin.
