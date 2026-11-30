# mayoi-symfony

Mayoi plugin for Symfony projects, used on top of `mayoi-php`.

## Scope (to be refined at the start of this repo's session — discuss with the user first)

- Twig: register the language (`.twig`, `.html.twig`) with highlighting and comments if Mayoi lacks it; consider a
  Twig language server if a free one fits.
- YAML: service definitions and config — go to the PHP class from a class name or service id; consider
  `yaml-language-server` for schema validation.
- Console: commands to run common `bin/console` tasks (cache:clear, debug:container, debug:router).
- Service/route index built from `bin/console debug:container --format=json` and `debug:router --format=json`,
  cached and refreshed on demand; keep it fast and off the UI thread.
- Generic Symfony only. Anything Oro-specific goes in `mayoi-oro`.

## Depends on

- `mayoi-php` (document in the README).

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
