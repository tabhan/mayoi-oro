# tabhan-php

A [Mayoi](https://github.com/sorrycc/Mayoi) plugin that adds PHP language support using the
[Intelephense](https://intelephense.com) language server (free tier).

You get Go to Definition (F12 or Ctrl/⌘-click on a class name, `use` statement, type, method or PHPDoc type),
hover, references, diagnostics, document and workspace symbols, formatting and
signature help. It works in local folders and in SSH folders.

Completion is not supported: in Mayoi 0.23.x, **Complete Word** does not show Intelephense's completions in this
setup, and Mayoi drops the `use` statements completions carry. It may start working with a later Mayoi.

This is the first of three plugins. It does not need the other two:

1. **tabhan-php** (this one): PHP
2. [tabhan-symfony](https://github.com/tabhan/mayoi-symfony): Symfony (Twig, YAML service config, console). Needs tabhan-php.
3. [tabhan-oro](https://github.com/tabhan/mayoi-oro): OroCommerce. Needs tabhan-php and tabhan-symfony.

## Prerequisites

Mayoi 0.23.0 or later. The PHP file icon needs a Mayoi release after 0.23.6; older versions ignore it.

Install these on **every machine where you open PHP folders**: your own machine, and each SSH host you open
folders on. Intelephense runs where the files are.

- Node.js 18 or later. It does not have to be on the editor's `PATH`: the plugin also finds nvm (default alias), volta, fnm and asdf installs
- Intelephense: `npm install -g intelephense`

If Intelephense is missing, Mayoi shows `npm install -g intelephense` when you open a PHP file.

## Install

`mayoi plugin install` takes one plugin per call. Install them in this order:

```sh
mayoi plugin install tabhan/mayoi-php
mayoi plugin install tabhan/mayoi-symfony
mayoi plugin install tabhan/mayoi-oro
```

Installed this way, `mayoi plugin update tabhan-php` brings the latest release: the `main` branch only ever holds
released versions. Other choices:

- `mayoi plugin install tabhan/mayoi-php@v1.0.0` stays on that release; `update` does not move it.
- `mayoi plugin install tabhan/mayoi-php@develop` follows the development branch, which may be unstable.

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

Measured on an OroCommerce 7.0 project (about 1 GB `vendor/`, Linux): the first index took about 1 min 45 s, with a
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

`src/resolve.js` is the language-server resolver. Mayoi runs it as `node -e` on the machine where the folder is,
so it also runs on SSH hosts. Plugin errors are under **Plugins → Show Plugin Log**.
