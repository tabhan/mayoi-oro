# mayoi-oro

Mayoi plugin `tabhan-oro` for OroCommerce / OroPlatform projects, used on top of `tabhan-php` (repo
`tabhan/mayoi-php`, `/opt/projects/mayoi-php`) and `tabhan-symfony` (repo `tabhan/mayoi-symfony`,
`/opt/projects/mayoi-symfony`).

## Scope (to be refined at the start of this repo's session — discuss requirements with the user first)

Reference point: the OroCommerce plugin on the JetBrains Marketplace for PhpStorm. It is a Java/IntelliJ plugin and
cannot be reused; use it only as a feature list. Candidate features:

- Navigation from Oro YAML configs (`Resources/config/oro/*.yml`: datagrids, actions/operations, workflows, api,
  navigation, acls, layouts, `entity_extend.yml`) to PHP classes, services and templates.
- Names of classes, service ids, datagrids and operations inside those YAML files (not via LSP completion, which
  does not work in Mayoi 0.23.5; see below).
- Commands for common Oro console tasks (`oro:migration:load`, `oro:entity-extend:update`,
  `oro:platform:update`, cache warmup, message queue consumer).
- Bundle-aware navigation (`Resources/views`, `Resources/public`, layout themes, `jsmodules.yml`).

Prioritize with the user before building; ship small features one at a time. Reuse what tabhan-php and
tabhan-symfony already provide instead of duplicating it.

## Depends on

- `tabhan-php` and `tabhan-symfony`. Mayoi has no plugin dependency mechanism: document them in the README only (no
  runtime self-check, no bundling).

## README

- Prerequisites, then one install block in order (`mayoi plugin install` takes one source per call):
  ```sh
  mayoi plugin install tabhan/mayoi-php
  mayoi plugin install tabhan/mayoi-symfony
  mayoi plugin install tabhan/mayoi-oro
  ```
- States that it needs tabhan-php and tabhan-symfony.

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
