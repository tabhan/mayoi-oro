# mayoi-symfony

Mayoi plugin `tabhan-symfony` for Symfony projects. It is a **fork of `tabhan-php`** (repo `tabhan/mayoi-php`, at
`/opt/projects/mayoi-php`, Git remote `upstream`): it ships everything tabhan-php does (Intelephense for PHP) plus the
Symfony features, so users install this plugin alone, never together with tabhan-php (both would register the
`php` language server; Mayoi runs one server per language).

## Fork model (decided 2026-11-30)

- Mayoi allows one language server per language. To add Symfony behaviour to PHP files, our `php` server is a proxy
  in front of Intelephense; the `yaml` and `xml` servers are our own.
- Forks of this plugin (e.g. tabhan-oro) change only: `plugin.json` (name, ids), `plugin/id.mjs` (PREFIX) and
  `src/server/platform.js` (extension hooks, all optional and documented in the file: `loaderFiles`, `extraFiles`,
  `indexFile`, `usageFile`, `usages`, `target`, `definitions`, `references`, `hover`, `jsModule`). The plugin
  name flows from plugin.json into the resolver (PLUGIN_NAME), storage folder and server logs.
- Pull tabhan-php changes with `git fetch upstream && git merge upstream/develop`; keep shared files close to
  upstream so merges stay easy. A plugin built on Symfony (e.g. for a platform) forks this repo the same way.

## Scope

- Twig: register the language (`.twig`, `.html.twig`) with highlighting and comments if Mayoi lacks it; consider a
  Twig language server if a free one fits.
- Service config navigation in YAML, XML and PHP config files (decided 2026-11-30): class name or service id →
  definition; PHP class declaration → its config definitions. Purely static: parse Composer autoload, bundles and
  config files ourselves; never run `bin/console` (decided: not even as a supplement).
- Bundles are found statically (`*Bundle.php` in src/ and vendor/, plus `config/bundles.php`); config files are
  those under bundle config dirs and the project's `config/`.
- Open File (incl. vendor) ⌘⌥P comes from tabhan-php (`plugin/`); here only
  `plugin/id.mjs` (PREFIX) and the ids in plugin.json differ.
- Routes (decided 2026-11-30): static index following Symfony's loading: root routing files (config/routes*,
  config/routing*, app/config/routing*) down `resource` imports; #[Route]/@Route only in imported controller dirs/files;
  prefixes and name prefixes accumulate along the chain. Never read routing files nobody imports (a platform's
  auto-loaded bundle routing, e.g. Oro's Resources/config/oro/routing.yml, belongs to that platform's fork); route-name strings → route;
  routing key → controller; controller method → config routes; hover; Go to Route ⌘⌥R (plugin/symfony.ts reads
  routes.json the servers write to the storage folder). Twig path() waits for Twig support.
- Twig (decided 2026-11-30): server `tabhan-symfony.twig` for language `twig` (Chroma's Twig lexer covers
  `*.twig`); template-name resolution incl. overrides/@!/legacy/twig paths; extension functions/filters/tests from
  dirs whose name contains "twig"; usages (references) read lazily from view dirs + src PHP; Toggle Twig Comment
  ⌘⌥/ in plugin/symfony.ts (plugins can only set lineComment; Twig has none).
- JavaScript (decided 2026-12-01): server `tabhan-symfony.javascript` for language `javascript`, the same proxy as
  `php` in front of typescript-language-server (settings `javascriptPath`, `javascriptArgs`, `tsserverPath`); when
  that program is missing the server runs on its own instead of showing the install hint. Module-name strings
  (`src/server/js.js`) resolve through `platform.jsModule` first (answered at once), then Node's rules (the upstream's
  answer wins when it has one). Mayoi's built-in TypeScript plugin is off by default and wins for JavaScript when on
  (bundled plugins come first in `serverContrib`).
- Later: console commands. No yaml schema validation for now.
- Generic Symfony only: nothing specific to any product or platform built on Symfony, in code or docs.

## README

- Prerequisites, then `mayoi plugin install tabhan/mayoi-symfony`. Says it includes tabhan-php's PHP support and
  must not be installed together with tabhan-php. Mentions no plugin built on top of it.

## Workflow

- Read first: `/opt/projects/mayoi/docs/PLUGINS.md`, `/opt/projects/mayoi/docs/PLUGINS-DESIGN.md`, built-in examples in
  `/opt/projects/mayoi/plugins/`, and `/opt/projects/mayoi-php` (a finished plugin following these conventions).
- Do not fork or modify Mayoi (`/opt/projects/mayoi`, upstream `sorrycc/Mayoi`).
- Develop with `mayoi plugin dev` from the repo root where possible; check **Plugins → Show Plugin Log**.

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
- An SSH folder runs the resolver as one remote command line: keep each resolver well under 128 KiB (the server is
  embedded brotli+base64 for this; currently ~32 KB).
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
