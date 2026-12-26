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
  `indexFile`, `usageFile`, `usageIndexed`, `usageDirs`, `usages`, `target`, `definitions`, `references`, `hover`, `hoverMore`,
  `referencesMore`, `jsData`). The plugin
  name flows from plugin.json into the resolver (PLUGIN_NAME), storage folder and server logs.
- Pull tabhan-php changes with `git fetch upstream && git merge upstream/develop`; keep shared files close to
  upstream so merges stay easy. A plugin built on Symfony (e.g. for a platform) forks this repo the same way.

## Scope

- Only in Symfony projects (decided 2026-12-26): activation is `workspaceContains:/composer.json`, never
  `onStartup`, and `symfonyProject` (`src/symfony.js`, one test for the servers and, through the resolver's mode
  `detect`, for the plugin) decides the rest. Elsewhere the yaml, xml, twig (and a fork's other) servers idle, `php`
  is plain Intelephense with its cache outside the folder, nothing is asked or written, and the commands say why.
  Mayoi starts a server for any file of its language whatever the activation is, so the resolver must hold this.
- Setting `active` (`automatic`, `on`, `off`; decided 2026-12-26), from tabhan-php: the folder's
  `.mayoi/settings.json` first, then the person's, read by the plugin and the resolver themselves (Mayoi takes no
  plugin setting from a folder, and reads none of SSH folders). `on` skips the detection; `off` idles every server.
  Never write that file, never ask.
- Keys (decided 2026-12-26), from tabhan-php (`plugin/handoff.mjs`): Mayoi gives a key that several plugins bind to
  one of them whatever the folder, so Open File and Rebuild Index hand themselves to the plugin the folder is for, and
  Rebuild Index also runs tabhan-typescript's where both take it. A command handed over is never handed on.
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
- No JavaScript here (decided 2026-12-01): Mayoi runs one language server per language, the first enabled plugin by
  name, and plugins cannot be enabled per folder, so JavaScript, TypeScript and `.feature` files belong to
  tabhan-typescript (`tabhan/mayoi-typescript`). This plugin only exports the data that plugin needs (`js.json`,
  `routes.json`; see "Files other plugins read"). It had a `javascript` server (a proxy in front of
  typescript-language-server, module names, import following); it was removed in 0.4.0-dev, with the settings
  `javascriptPath`, `javascriptArgs`, `tsserverPath`. Do not add a server for JavaScript back.
- Index files and commands (decided 2026-12-01): the servers write `routes.json` and `classes.json` (Composer
  autoload by file name) to the storage folder. Rebuild Index ⇧⌘; writes a token to `reindex` there; servers answer
  in `reindex.ack`, rebuild and write `reindex.done`. With no server running the commands run the server script
  once (`index` mode) through `plugin/launch.mjs` (generated by build.mjs: launcher + resolver). Go to Class ⌘⌥O.
  Server mode `html` exists for forks (no html server in this plugin's manifest: it would take the language).
- Editor-side cost (decided 2026-12-01): moejs is an interpreter with a 10 s watchdog, so the plugin never loops
  over a large list. The servers write `classes.items.json` (the class picker's items, `[{label, description}]`);
  `plugin/pick.mjs` `pickLarge` hands such lists to `window.pick` without the prelude's per-item copies; items made
  from index files are cached per file mtime (`fileCache`, 40 MB budget). One index build per storage folder is
  shared by all callers (`build`); no server is waited for unless a file of a server language was opened
  (`openedLanguages`); `reindex.done` may carry `<token> ok` / `<token> fail <message>` (plugin reads both forms).
- Server speed and failures (decided 2026-12-01, after an audit; `test/robust.test.mjs` holds each rule):
  - No request waits for the index: while it builds, an own server answers after 1.2 s at the latest with null (a
    start from the parse cache takes 0.8 s on a large project), a proxy after 0.7 s with the upstream's answer, and
    at once where the text shows the place is not ours (no target and no string). `refresh` (the stat pass) and
    Rebuild Index run behind the answers; Rebuild Index builds a second index and swaps it in.
  - The proxies forward every message at once and in order, and work out our part beside it. Ours that stands
    alone (a definition) answers at once; ours that joins (hover, references) answers alone after 2.5 s without the
    upstream. A cancel is answered at once. An upstream that ends is started again once (initialize and the open
    documents are sent again); after a second end the proxy stays with our own answers.
  - `setOpen` only notes the text; the maps (read through getters) take it in at the next read, one file at a time
    (`_apply`), at the file's place in the order of the files. Never loop over all files per change.
  - `index.usages()` is one shared scan, kept per file (time and size; a document change reads that file alone; a
    change of the names the index defines, `namesGen`, reads all again; once a minute the files' times are looked
    at). It runs a second after the index is ready, before the class list. A save is told to the other servers
    through the storage folder's `changed` file (`<pid> <count> <file>`); each reads that file again (`index.saved`).
  - Folders are listed and files read in slices of a few ms with a pause after each (`pacer` in `files.js`), not
    with one awaited call per file: a third of the time, and no request waits longer than a slice.
  - Bundles and config files are indexed in the order of their paths, so the order of definitions is the same at
    every start.
  - The storage folder also holds `index-<hash>.json` (the parse cache by file time and size; the first build of a
    folder holds `index-<hash>.json.lock` and the other servers wait for its cache), `writer` (the lease of the one
    server that writes the side files) and `classes.hash`.
  - Files are read through `src/server/files.js` (`readText`, `readStat`: 2 MB cap checked before the read). Line
    scanners skip lines over 2,000 characters; patterns use `[ \t]*` at line starts and no two adjacent
    quantifiers that match the same characters.
  - Servers run with `--max-semi-space-size=4 --expose-gc` and collect once after the first usage scan and after
    Rebuild Index (about 180 MB less memory each on a large project). The node options come before the script in
    the launch's `args`.
- Controllers, templates and bundles (decided 2026-12-01): the first line of a Twig file stands for the file
  (target `templateFile`): definition is the other file of its name (override ↔ original), else its uses;
  references are its uses; hover has both. `#[Template]` / `@Template` without a name is guessed as Sensio did
  (Symfony's own attribute always has a name). `'@XBundle/...'` strings in PHP are files. The usage scan also reads
  the indexed PHP files outside `src/`. The servers write `bundles.json` and `templates.json`; Go to Template ⌘⌥T,
  Go to Bundle (no key).
- `js.json` (decided 2026-12-01): written by `src/server/jsdata.js` from `writeSide` (see below); a platform
  fork adds aliases and translation domains through `platform.jsData`.
- Later: console commands. No yaml schema validation for now.
- Generic Symfony only: nothing specific to any product or platform built on Symfony, in code or docs.

## Files other plugins read

The servers write these files to the storage folder (`<root>/.mayoi/tabhan-symfony/`, setting `storagePath`);
another plugin (tabhan-typescript) reads them as plain JSON and must tolerate a missing file (no server has run yet)
and unknown extra keys. All are written by the one server that holds the lease (`writer`), by `writeSide`, about a
second after the index changed and on Rebuild Index; each is written only when its text changed (`writeChanged`),
atomically (temp file, rename). A format change bumps the file's `v` (arrays have none: add keys, never change them).

- `js.json`: `{"v":1,"bundles":{...},"publicDir":"<abs path>"|null,"aliases":[],"jsDomains":[]}`.
  - `bundles`: short name -> the bundle's absolute directory (where its `Resources/` is). The short name is the one
    in `bundles/<short>/` asset paths, Symfony's `assets:install` convention: the bundle class name in lower case
    without the `Bundle` suffix (`AcmeFooBundle` -> `acmefoo`); the first bundle in index order wins a duplicate;
    keys are sorted.
  - `publicDir`: the absolute path of the project's `public/` (else `web/`), `null` when neither exists.
  - `aliases`: `[{name, target, prefix, file, line}]`, empty for plain Symfony; `jsDomains`: translation domains
    exposed to JavaScript, empty for plain Symfony. A platform fork fills both (and may redefine `bundles`
    and `publicDir`) through `platform.jsData(index)`; its keys and rules are in the fork's CLAUDE.md.
- `routes.json`: `[{name, path, methods, controller, file, line}]` sorted by `name`: `path` is the full path with
  prefixes (`""` when unknown), `methods` an array (empty = any), `controller` the `Class::method` or service string
  as written (`""` when none), `file` the file that defines the route (a routing file, or the controller for attributes) relative to the project root, and `line` its 0-based line.
- A platform fork may write more files (for example translations); the format is in that fork's CLAUDE.md.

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
- SSH folders must work. A language server or helper runs on the folder's machine: use `resolve` (runs there);
  `localResolve` (local only) is added next to it for Windows, which has no `sh` (decided 2026-12-01). `resolve` stdin is `{root, settings}` with explicitly stored settings only (no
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
- Linux allows one argument 128 KiB (`MAX_ARG_STRLEN`; the whole command line 2 MB, macOS 1 MB). The resolver is
  therefore cut into arguments of 24,000 characters that a one-line script joins (`BOOT`, `parts` in
  `scripts/build.mjs`; `resolverArgs(mode)` in `plugin/launch.mjs` for the plugin's commands). Mayoi's stdin for a
  resolver is its `{root, settings}` JSON, and the storage folder is empty on a first run, so the script can only
  come in the arguments. A test keeps every argument under 32 KB.
- Windows local folders (decided 2026-12-01; not observed on a real Windows host): every server has
  `localResolve: node src/local/<mode>.cjs` (generated by `scripts/build.mjs`: `resolver.cjs` is the resolver as a
  module, each stub sets `process.argv[1]` to the mode and requires it); SSH keeps the `sh` `resolve`. The plugin's
  commands run scripts through `runner` of `plugin/main.ts` (`plugin/node.mjs`, from tabhan-php): sh first, else
  `node -e` (a script over 16,000 characters goes in on stdin: Windows allows 32,767 in a command line). Keep the
  node twin of a shell script in step (`LIST_NODE`). npm programs are `.cmd` files there: PATHEXT is tried and the
  proxy starts one with a shell. Not handled: see README (Windows).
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
