# mayoi-php

Mayoi plugin that gives PHP files Go to Definition, hover, completion, references, diagnostics, symbols and
formatting through the **Intelephense** language server.

## Scope

- A `plugin.json` declaring a language server for `php`, modeled on `/opt/projects/mayoi/plugins/basedpyright`.
- Command `intelephense --stdio`; install hint `npm install -g intelephense`.
- Settings: `path` (program name or path), `args`, optional `licenceKey` passed as the
  `initializationOptions.licenceKey` for users who buy a licence. Also expose useful Intelephense settings such as
  `files.maxSize` and `environment.phpVersion` if the manifest can map them to server settings.
- Free tier only by default. Free: completion, hover, definition, references, diagnostics, symbols, formatting,
  signature help. Paid (do not rely on): rename, go to implementation/type definition, code actions.
- Not in scope: Symfony, Twig, YAML, Oro (later plugins).

## Done when

- On a real OroCommerce project (large `vendor/`), definition, hover, completion and diagnostics work, and indexing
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
- Release with Git tags (`v1.0.0`); users install with `mayoi plugin install tabhan/<repo>@<tag>`.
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
