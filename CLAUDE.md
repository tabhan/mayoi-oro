# mayoi-php

Mayoi plugin that gives PHP files Go to Definition, hover, references, diagnostics, symbols and
formatting through the **Intelephense** language server.

## Scope

Decided requirements (see README for user-facing detail):

- Plugin name `tabhan-php` (repo stays `mayoi-php`); sibling plugins are `tabhan-symfony`, `tabhan-oro`.
- Language server for `php` via `resolve` running `node -e <src/resolve.js>` (embedded into `plugin.json` by
  `scripts/build.mjs`). Not `localResolve`: it does not run on SSH folders, and remote must work.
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
- Not in scope: Symfony, Twig, YAML, Oro (later plugins).
- Tests: `npm test` (manifest, resolver, Intelephense smoke). Editor behaviour is checked manually by the user.

## Done when

- On a real OroCommerce project (large `vendor/`), definition, hover and diagnostics work, and indexing
  finishes without Mayoi's plugin limits stopping it. Note the indexing time and memory in the README.
- Opening a PHP file with Intelephense missing shows the install hint.
- The README documents prerequisites (Node, intelephense), settings and the three-plugin install block.

## Shared context

- This is one of three independent Mayoi plugins, each in its own repo under GitHub user `tabhan`:
  1. `mayoi-php` — PHP language support via the Intelephense language server (free tier).
  2. `mayoi-symfony` — Symfony support (Twig, YAML service config, console).
  3. `mayoi-oro` — OroCommerce-specific support.
  Build them in that order; each later plugin assumes the earlier ones are installed.
- Mayoi is a Go code editor; its source is at `/opt/projects/mayoi` (upstream `sorrycc/Mayoi`). Do not fork or modify
  it. If the plugin API lacks something, note it as an upstream issue instead of working around it in Mayoi.
- Read before working: `/opt/projects/mayoi/docs/PLUGINS.md` (user and author docs) and
  `/opt/projects/mayoi/docs/PLUGINS-DESIGN.md` (API and contribution points). Built-in examples:
  `/opt/projects/mayoi/plugins/` (e.g. `basedpyright/plugin.json` for a language server, `todos/` for a JS plugin).
- Mayoi has no plugin dependency mechanism, and `mayoi plugin install` clones with `--depth 1` and no submodules.
  Dependencies are documented in the README only (decided: no runtime self-check, no bundling).
- Plugins run in moejs (no Node, no `require`); npm deps are bundled with `mayoi plugin pack`.

## Workflow

- Develop with `mayoi plugin dev` from the repo root; it reloads on save.
- Test against a real OroCommerce project, checking the feature in the editor, not only that the manifest loads.
- Check plugin errors under **Plugins → Show Plugin Log**.
- Branches: `main` (GitHub default) holds releases only; day-to-day commits go to `develop`. Mayoi has no
  "latest release": `mayoi plugin install`/`update` without a ref take the default branch's head, so keeping
  `main` at the last release makes plain installs follow releases. Same rule for all three plugins.
- Release: merge `develop` into `main` (fast-forward), bump `version` in `plugin.json`, tag `vX.Y.Z`, push both.
- Ask before creating the GitHub repo or pushing.

## Commits

- One imperative subject line of 72 characters or fewer; detail in a short body.

## README

- Must list prerequisites and the install order of all three plugins, with one copy-paste block:
  ```sh
  mayoi plugin install tabhan/mayoi-php
  mayoi plugin install tabhan/mayoi-symfony
  mayoi plugin install tabhan/mayoi-oro
  ```
  (Verify whether `mayoi plugin install` accepts several names in one call; if it does, use one line.)
- Each README states which of the other plugins it needs.
