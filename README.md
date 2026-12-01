# tabhan-php

A [Mayoi](https://github.com/sorrycc/Mayoi) plugin that adds PHP language support using the
[Intelephense](https://intelephense.com) language server (free tier).

You get Go to Definition (F12 or Ctrl/⌘-click on a class name, `use` statement, type, method or PHPDoc type),
hover, references, diagnostics, document and workspace symbols, formatting and
signature help. It works in local folders and in SSH folders.

Completion is not supported: in Mayoi 0.23.x, **Complete Word** does not show Intelephense's completions in this
setup, and Mayoi drops the `use` statements completions carry. It may start working with a later Mayoi.

## Prerequisites

Mayoi 0.23.0 or later. The PHP file icon needs a Mayoi release after 0.23.6; older versions ignore it.

Install these on **every machine where you open PHP folders**: your own machine, and each SSH host you open
folders on. Intelephense runs where the files are.

- Node.js 18 or later. It does not have to be on the editor's `PATH`: the plugin also finds nvm (default alias), volta, fnm and asdf installs. On **Windows** (local folders) it must be on the `PATH` as `node`, which the Node installer and nvm-windows do; the plugin also tries nvm-windows' and the installer's folders for its own commands
- Intelephense: `npm install -g intelephense`

The plugin offers to install what is missing. When a folder with a `composer.json` opens, or when you open a PHP
file in any other folder, it looks for Intelephense on the folder's machine, where the server would look: in the
folder of the `node` it finds, then on the `PATH`. If it is not there, a notification says so with an **Install**
button, which runs `npm install -g intelephense` on that machine (the SSH host for a remote folder) and shows npm's
error if it fails. Afterwards, restart the server from **Plugins → Show Language Servers** (the notification opens
that list), or reopen the folder: a plugin cannot restart a language server itself.

- The notification is a toast that goes away after 20 seconds. If you did not answer it, it comes back the next time
  you open the folder in a new Mayoi session, three times in all for the same missing program. **Install Missing
  Language Servers** in the command palette checks again at any time.
- A folder without `composer.json` in which you open no PHP file is never checked.
- With the `path` setting naming another program or path, the plugin checks that one and only reports it missing;
  it never installs over your own choice.
- Without npm on that machine, the notification shows the command to run instead.

Mayoi itself also shows `npm install -g intelephense` when you open a PHP file and the program is missing.

## Install

```sh
mayoi plugin install tabhan/mayoi-php
```

Installed this way, `mayoi plugin update tabhan-php` brings the latest release: the `main` branch only ever holds
released versions. Other choices:

- `mayoi plugin install tabhan/mayoi-php@v1.1.0` stays on that release; `update` does not move it.
- `mayoi plugin install tabhan/mayoi-php@develop` follows the development branch, which may be unstable.

## Open files in vendor

Mayoi's Quick Open (⌘P) lists only the files Git tracks, so it never shows the Composer vendor directory. The plugin
adds a command that does:

| Command | Shortcut | What it does |
| --- | --- | --- |
| **Open File (incl. vendor)** | ⌘⌥P (Ctrl+Alt+P) | Fuzzy-find any file: what Git lists (tracked and untracked, not ignored) plus every file of the vendor directory |
| **Refresh File List (incl. vendor)** | none | Lists the files again now |

Ignored folders stay out because Git ignores them, and `var/`, `public/media/` and `public/bundles/` are left out even when Git tracks a file in them (the `openFileExcludes` default). In a folder that is not a
Git repository, `var/`, `public/media/` and `public/bundles/` are left out. The `openFileExcludes` setting leaves out
more, as globs relative to the folder: `["vendor/**/docs", "public/build"]`.

The list is made on the folder's machine (the SSH host for a remote folder). In a folder with a `composer.json` it
is made a few seconds after the folder opens, so the first **Open File** has it; elsewhere, the first time you use
the command. Once the list is a minute old, the next **Open File** lists Git's files again in the background. The
vendor directory's files, most of the list, are listed again only when Composer installed or updated
(`composer.lock` or `vendor/composer/installed.json` changed), or with **Refresh File List (incl. vendor)**.

Search ranks as Quick Open does: the file name first, so `Order.php` puts a file of exactly that name on top, and a
folder narrows it, as `Entity/Order`. With nothing typed, the files you opened recently come first, then the
folder's files by path, then the vendor directory's.

Each **Open File** writes its timings to the plugin log (**Plugins → Show Plugin Log**), as
`Open File: 131997 files; list 0 ms, items 3 ms, hand-off 180 ms; 183 ms`: the time to get the list, to put the
recent files first, and to hand the list to Mayoi's pick box.

To use ⌘P (or ⌘N) for it instead of Mayoi's own Quick Open (or New File), bind it in `keybindings.json`
(**File → Open Keyboard Shortcuts (JSON)**, or `keybindings.json` at the bottom of the settings sidebar):

```json
[
  { "key": "cmd+p", "command": "tabhan-php.openFile" }
]
```

Mayoi's Quick Open then has no shortcut; it stays in the **Go** menu and the command palette (⇧⌘P) as **Quick Open…**. Its `:line` and
`@symbol` forms are not in the plugin's box.

## Settings

Set these under `plugins.tabhan-php` in settings.json, or on the Plugins page of the settings window.

| Setting | Default | What it does |
| --- | --- | --- |
| `path` | `intelephense` | The Intelephense program, by name or path |
| `args` | `["--stdio"]` | Its arguments |
| `licenceKey` | empty | Intelephense licence key. Empty uses the free tier |
| `maxFileSize` | `5` | Largest PHP file that gets indexed, in MB (Intelephense's own default is 1) |
| `phpVersion` | empty | PHP version to check against, such as `8.3.0`. Empty uses Intelephense's default |
| `useGitignore` | `true` | Skip what Git ignores (`.gitignore` files, `.git/info/exclude`, global excludes), except the Composer vendor directory |
| `excludes` | `[]` | More glob patterns to skip, such as `**/var/**` |
| `storagePath` | `.mayoi/tabhan-php` | Where the index cache goes, relative to the project or absolute |
| `autoExcludeCache` | `true` | Add the cache folder to `.git/info/exclude`, so Git ignores it |
| `maxMemory` | `0` | Node heap limit for Intelephense, in MB. `0` keeps Node's default |
| `openFileExcludes` | `["var", "public/media", "public/bundles"]` | Globs left out of **Open File**, such as `public/media` |

The Composer vendor directory is always indexed, even when Git ignores it. It is read from
`COMPOSER_VENDOR_DIR`, then from `config.vendor-dir` in `composer.json` (or in the file `COMPOSER` points to),
and otherwise defaults to `vendor`. Intelephense's default excludes stay in place, including
`**/vendor/**/{Tests,tests}/**`.

The excludes are worked out when the server starts. After you change `.gitignore`, restart the server from
**Plugins → Show Language Servers**.

## PHP file icon

Mayoi's built-in file icons have none for PHP. The plugin brings a file icon theme, **Mayoi + PHP**, that gives
`.php` files a purple code icon and leaves every other file and folder with Mayoi's own icons. Choose it under
**View → Theme → File Icon Theme**. This needs a Mayoi release after 0.23.6, the first with plugin icon themes;
older versions ignore the theme. Only one icon theme is active at a time, so with another theme (such as
Material Icon Theme) you get that theme's PHP icon instead.

## How indexing works

The first time you open a project, Intelephense parses every PHP file that is not excluded and writes an index
to `.mayoi/tabhan-php/` in the project. Until that finishes, features that work within the current file are
available, but cross-file features are incomplete. Later starts read the cache and only parse the files that
changed. Mayoi tells the server when files change while you edit.

To see when indexing has finished, open **Plugins → Show Plugin Log** and look for
`Indexer: Indexing finished. N of N files indexed in X s.` Mayoi has no progress display for language servers.

Measured on a large real-world project (about 1 GB `vendor/`, Linux): the first index took about 1 min 45 s, with a
peak of about 3 GB of memory for the Intelephense process and a 160 MB cache. Later starts are ready in about 10 s.

To force a full reindex, delete `.mayoi/tabhan-php` in the project (on the SSH host for a remote folder), then
restart the server from **Plugins → Show Language Servers**. Restarting alone is enough after you change
`.gitignore` or the exclude settings.

## Free and paid features

The free tier covers everything listed at the top (and completion, which this plugin does not support yet). Rename, Go to Implementation, Go to Type Definition and code
actions need an Intelephense licence. Set `licenceKey` and Mayoi offers them when the server supports them.

## Development

```sh
npm test                 # manifest, resolver and Intelephense smoke tests (needs intelephense)
node scripts/build.mjs   # embed src/resolve.js into plugin.json after editing it
mayoi plugin dev         # load the plugin from this folder; it reloads on save
```

`src/resolve.js` is the language-server resolver. In a local folder Mayoi runs it as `node src/resolve.js`
(`localResolve`; no shell is needed, so this works on Windows). For an SSH folder it runs as `node -e` through
`resolve` and a small `sh` launcher that finds node. The plugin's own commands (Open File, the program check) use
`sh` too and fall back to `node` where there is none. Windows is untested by the author. Plugin errors are under **Plugins → Show Plugin Log**.
