# tabhan-symfony

A [Mayoi](https://github.com/sorrycc/Mayoi) plugin for Symfony projects. It brings PHP language support through the
[Intelephense](https://intelephense.com) language server (free tier) and adds navigation between Symfony service
configuration (YAML, XML and PHP) and PHP classes.

It includes everything of [tabhan-php](https://github.com/tabhan/mayoi-php), from which it is forked: install
**this plugin alone, not together with tabhan-php**. Mayoi runs one language server per language, and both plugins
bring one for PHP.

## Features

### PHP (Intelephense)

Go to Definition (F12 or Ctrl/⌘-click on a class name, `use` statement, type, method or PHPDoc type), hover,
references, diagnostics, document and workspace symbols, formatting and signature help. It works in local folders
and in SSH folders.

Completion is not supported: in Mayoi 0.23.x, **Complete Word** does not show Intelephense's completions in this
setup, and Mayoi drops the `use` statements completions carry. It may start working with a later Mayoi.

### Symfony services

In service config files (`.yaml`/`.yml`, `.xml` and PHP `ContainerConfigurator` files), **Go to Definition**
(F12 or Ctrl/⌘-click) works on:

| Under the cursor | Goes to |
| --- | --- |
| A class name (`class: App\Foo`, a class-named service id, `class="..."`, `Foo::class`) | The PHP class |
| A service reference (`'@app.mailer'`, `!service`, `alias`, `parent`, `decorates`, `<argument type="service" id>`, `service('...')`) | Where that service is defined, in any of the three formats; several definitions (overrides) are listed |
| A service id being defined (`app.mailer:`, `<service id="app.mailer">`) | The class of that service, following aliases and parents |
| `%parameter%`, `param('...')` | Where the parameter is defined |
| A method in `calls`, `factory` or `<call method>` | The method in the service's class or its parents |
| `imports` / `resource` file paths, including `@SomeBundle/...` | The file |

**Hover** shows a service's class and where it is defined; **Find References** on a service or parameter lists where
it is defined and every config file that uses it.

In PHP files:

- **Go to Definition** on the name of a class declaration (`class Mailer`) lists the config entries of that class:
  services with that class, class-named aliases, and the `resource:` (prototype) entry that registers it
  automatically. Hover on that name adds the list to Intelephense's hover, and Find References adds them to
  Intelephense's references.
- **Go to Definition** on a string that is a known service id or parameter name (`$container->get('app.mailer')`,
  `getParameter('app.locale')`, `service('app.mailer')` in PHP config) opens its definition. Everything else goes to
  Intelephense as before.

### Symfony routes

Routes are found the way Symfony loads them: from the root routing files (`config/routes.yaml`, `config/routes/**`,
`config/routing*.yml`, `app/config/routing*.yml`) down their `resource` imports, in YAML, XML and PHP
(`RoutingConfigurator`), and from `#[Route]` attributes and `@Route` annotations in the controller folders and files
those imports load. The `prefix` and `name_prefix` of every import on the way, and the class's own path and name
prefix, are applied. A route without a name gets Symfony's default name. A routing file that nothing imports is not
read.

- **Go to Definition** on a route name opens where the route is defined (the attribute, or the key in a routing
  file). In PHP this works for `generateUrl('...')`, `redirectToRoute('...')`, `->generate('...')`, `path()`,
  `url()` and any string that is a known route name; in YAML and XML values too.
- In a routing file, Go to Definition on a route's name opens its controller method; on `controller` /
  `_controller` it opens the method.
- On a controller method's name in PHP, Go to Definition lists the routing-file routes that point to it, and hover
  lists all its routes (name, methods, full path).
- Hover on a route name shows its methods, full path, controller and where it is defined.
- **Go to Route** (⌘⌥R, Ctrl+Alt+R) searches every route by name or path and opens its definition. It reads the
  list the language servers write to `routes.json` in the storage folder; when the list is not there yet, the
  command builds the index first (see [Rebuild Index](#rebuild-index)).

Routes added by loaders that run code (custom loader types, routes built in PHP, bundles that load their own
routing files) are not known. Twig's `path()` is
not covered yet.

### Twig

Mayoi highlights `.twig` files already. The plugin adds a language server for them, and Twig lookups in the other
files:

- **Go to Definition** on a template name (any string ending in `.twig`, in templates, PHP, YAML and XML) opens the
  template. `@Acme/...` looks in `templates/bundles/AcmeBundle/` (an override, listed first, as Twig uses it) and
  in the bundle's `Resources/views/` or `templates/`; `@!Acme/...` skips overrides; `AcmeBundle:Dir:file.html.twig`
  and the `paths` of the Twig config are understood; other names are under `templates/`.
- In templates, Go to Definition on a function (`foo()`), filter (`|bar`) or test (`is baz`) opens the PHP method
  that implements it, found in the Twig extensions (`new TwigFunction|TwigFilter|TwigTest(...)` and
  `#[AsTwigFunction]`-style attributes) of the folders named like `Twig` in `src/` and the vendor directory. On
  `path('...')` / `url('...')` it opens the route.
- **Find References** on a template name lists the templates and the PHP files that use that template (the PHP
  files of `src/`, and the controllers and config files the index reads elsewhere); on a route name in `path()` /
  `url()`, the templates that link to it.
- Hover shows the files a template name loads, and the method behind a function, filter or test.
- **Toggle Twig Comment** (⌘⌥/, Ctrl+Alt+/) wraps the selected lines in `{# #}`, or unwraps them. Mayoi's own Toggle
  Line Comment (⌘/) has no Twig comment.

Not covered yet: blocks and macros, variables, and functions defined by Twig itself in its parser (`block`, `parent`).

### Controllers, templates and bundles

A template file has no line that names it, so **its first line stands for the file**: put the cursor anywhere on
line 1 that is not a template name, function or filter of its own.

| Under the cursor | Go to Definition (F12, Ctrl/⌘-click) | Find References (⇧F12, Shift+F12) | Hover |
| --- | --- | --- | --- |
| Line 1 of `templates/bundles/AcmeBundle/mail.html.twig` (an override) | The bundle's template it replaces | The templates and controllers that use it | Its name (`@Acme/mail.html.twig`), what it overrides, and its uses |
| Line 1 of a bundle's template | Its override in `templates/bundles/`, when there is one | The same; a name written `@!Acme/...` counts for the bundle's file only | Its name, the override Twig loads instead, and its uses |
| Line 1 of any other template | The places that use it (there is no other file of its name) | The same places | Its name and its uses |

A use is a string that names the template: `extends`, `include`, `embed`, `import`, `render('...')`,
`renderView('...')`, `#[Template('...')]`.

In PHP files:

- `#[Template('blog/show.html.twig')]` and `render('@Acme/mail.html.twig')` open the template, like every template
  name.
- `#[Template]` or `@Template()` **without a name** (SensioFrameworkExtraBundle) opens the template guessed from the
  action below it: `App\Controller\Shop\CartController::showItem` is `shop/cart/show_item.html.twig`, and
  `listAction` of a bundle's `NoticeController` is `@Acme/notice/list.html.twig`, or `@Acme/Notice/list.html.twig`
  as older versions named it. Symfony's own `#[Template]` (6.2 and later) always has a name.
- A string that starts with a bundle's name, such as `$kernel->locateResource('@AcmeBundle/Resources/config/x.yml')`,
  opens that file of the bundle.

**Go to Template** (⌘⌥T, Ctrl+Alt+T) lists every Twig template by the name Twig loads it by (`@Acme/mail.html.twig`,
`blog/show.html.twig`); an overridden template shows once per file, the override first. **Go to Bundle** (from the
command palette) lists every bundle and opens its class; the detail line is the bundle's folder. Both read lists
the language servers write to the storage folder (`templates.json`, `bundles.json`) and, like **Go to Route**, build
the index first when the list is missing. A template added outside the editor joins the list on the next
**Rebuild Index**.

### JavaScript

The plugin brings the language server for JavaScript files (`.js`, `.mjs`, `.cjs`). It is a thin layer in front of
[typescript-language-server](https://github.com/typescript-language-server/typescript-language-server):

- With `typescript-language-server` installed, JavaScript files get what it gives: Go to Definition, hover,
  references, problems, symbols and the rest. The plugin passes everything through.
- A **module name** opens the module's file with **Go to Definition**, with or without typescript-language-server,
  and **hover** shows the file. Module names are the strings of `import ... from 'x'`, `import 'x'`,
  `export ... from 'x'`, `import('x')`, `require('x')` and the dependency lists of AMD `define([...])` and
  `require([...])`. Relative names (`./x`, `../x`) resolve from the file; other names are looked up in
  `node_modules` from the file's folder up to the project. A loader prefix (`text!./x.html`) is ignored. When
  typescript-language-server has its own answer for such a name, its answer is used.
- A **name a module gave** opens that module. Go to Definition on `settings` in `settings.getRate()`, where
  `import settings from 'shop/settings'` (or `const settings = require(...)`, or an AMD `define([...], function(settings)`)
  brought it, opens the module's file at the declaration behind its export: `export default settings;` is followed
  to `const settings = {`. On a named import it opens the `export` of that name. On a member (`getRate`) it opens
  the line that defines it in the module: a property or method of the exported object or class, also inside
  `Base.extend({...})`, or `X.prototype.name =`. One level only: `a.b.c` resolves `b`, not `c`. Hover shows that
  line. typescript-language-server's own answer is kept whenever it leaves the file; the plugin steps in when the
  answer is empty or stops at the import line, which is what happens for module names only a bundler resolves.
- Without typescript-language-server, module names and the names imports give are all that works in JavaScript
  files. The server's line in
  **Plugins → Show Plugin Log** says so. Install it with `npm install -g typescript-language-server typescript@5`
  and restart the server from **Plugins → Show Language Servers**.

Mayoi's built-in **TypeScript** plugin also serves JavaScript, and Mayoi runs one server per language. The built-in
plugin is off by default; leave it off. When it is on, Mayoi picks it for JavaScript files (built-in plugins come
first) and this plugin's module navigation does not run. TypeScript files (`.ts`, `.tsx`) and `.jsx` files are not
served by this plugin.

#### How services are found

Everything is read statically from the files; `bin/console` is never run, so it works without a working PHP
environment, database or cache, and on SSH hosts.

- Classes are found through Composer's generated `vendor/composer/autoload_psr4.php` and `autoload_classmap.php`
  (and the project's `composer.json` `autoload`).
- Bundles are the `*Bundle.php` files under `src/` and the vendor directory, and those in `config/bundles.php`.
- Config files are those under each bundle's `Resources/config/` and `config/` folders and the project's `config/`
  (and `app/config/`). Controllers are the PHP files in the folders and files that routing imports load.

The index is built when a server starts (about a second for a large project with 300 bundles and 3,500 config
files) and follows changes: open documents as you type, other files when they change on disk.

Limitations of a static index:

- Services that bundles create in PHP code (extensions and compiler passes), such as `doctrine.orm.entity_manager`
  or cache pools, are not known. Neither are services from attributes (`#[AsAlias]`, `#[Autoconfigure]`) or
  `_instanceof`.
- `when@env` blocks and every `config_*.yml` are all indexed: a service defined for several environments lists
  every definition.
- PHP files only get Symfony lookups on a class declaration name and in string literals; elsewhere Intelephense
  answers alone. There is no inline "defined in" marker above classes.

The yaml and xml language servers of this plugin take every YAML and XML file of the folder. Another plugin that
brings a YAML or XML language server cannot run alongside them.

## Prerequisites

Mayoi 0.23.0 or later. The PHP file icon needs a Mayoi release after 0.23.6; older versions ignore it.

Install these on **every machine where you open Symfony folders**: your own machine, and each SSH host you open
folders on. The servers run where the files are.

- Node.js 18 or later. It does not have to be on the editor's `PATH`: the plugin also finds nvm (default alias), volta, fnm and asdf installs. On **Windows** (local folders) it must be on the `PATH` as `node`, which the Node installer and nvm-windows do; the plugin also tries nvm-windows' and the installer's folders for its own commands
- **Required**, the language servers for PHP and JavaScript files, in one command:
  `npm install -g intelephense typescript-language-server typescript@5`

  `typescript@5`: TypeScript 7 no longer ships the `tsserver.js` that typescript-language-server runs. A project
  with its own TypeScript 5 or 6 in `node_modules` uses that one.

Without Intelephense, PHP files get only the Symfony names in strings; without typescript-language-server,
JavaScript files get only module names and the names imports give.

The plugin offers to install what is missing. When a folder with a `composer.json` opens, it looks for both
programs on the folder's machine, where the servers would look: in the folder of the `node` it finds, then on the
`PATH`. In any other folder it looks only once you open a PHP or JavaScript file, and only for the program that
serves it. If one is not there, a notification says so with an **Install** button, which runs `npm install -g` with
the missing packages on that machine (the SSH host for a remote folder) and shows npm's error if it fails.
Afterwards, restart the servers from **Plugins → Show Language Servers** (the notification opens that list), or
reopen the folder: a plugin cannot restart a language server itself.

- The notification is a toast that goes away after 20 seconds. If you did not answer it, it comes back the next time
  you open the folder in a new Mayoi session, three times in all for the same missing programs. **Install Missing
  Language Servers** in the command palette checks again at any time.
- With the `path` or `javascriptPath` setting naming another program or path, the plugin checks that one and only
  reports it missing; it never installs over your own choice.
- Without npm on that machine, the notification shows the command to run instead.

## Install

If tabhan-php is installed, remove it first (`mayoi plugin remove tabhan-php`), then:

```sh
mayoi plugin install tabhan/mayoi-symfony
```

Installed this way, `mayoi plugin update tabhan-symfony` brings the latest release: the `main` branch only ever holds
released versions. Other choices:

- `mayoi plugin install tabhan/mayoi-symfony@v0.2.0` stays on that release; `update` does not move it.
- `mayoi plugin install tabhan/mayoi-symfony@develop` follows the development branch, which may be unstable.

## Go to Class

**Go to Class** (Command Palette; no shortcut, as ⌘⌥O is Mayoi's Open Folder in New Window) lists every PHP class, interface, trait and enum Composer's autoload reaches, in
the project and the vendor directory, and opens the file at the declaration. The label is the whole class name, so
both the short name (`Mailer`) and a namespace (`Acme\Demo`) match.

The list comes from file names, without reading the files: the PSR-4 and PSR-0 folders of
`vendor/composer/autoload_psr4.php` and `autoload_namespaces.php` (a file whose name starts with a capital letter is
a class; `Resources` and `node_modules` folders are skipped), plus the class map. The language servers write it to
`classes.json` in the storage folder when they start, after a PHP file is saved, and on **Rebuild Index**. A class
file added outside the editor shows up after one of those.

On a project with 104,000 class files the list takes 0.7 s to make and is 4.9 MB. Next to it the servers write
`classes.items.json` (19 MB there): the same list as the pick box's items. The command only reads and parses that
file, since making 104,000 items takes seconds in a plugin's JavaScript, and it reads the file again only when it
changed. The class's file opens first and the cursor then goes to the declaration, found in the editor's text.
Each use writes its timings to the plugin log (**Plugins → Show Plugin Log**), as
`index: classes.items.json (19030161 characters): read 610 ms, parse 190 ms, items 0 ms; 800 ms` and
`Go to Class: 104492 classes; list 812 ms, hand-off 240 ms; 1052 ms`.

## Rebuild Index

**Rebuild Index** (⇧⌘;, Ctrl+Shift+;) makes the plugin's language servers build their index of bundles, config files,
routes and classes again from nothing, and lists the files of **Open File** again. Use it after `composer install`,
after switching branches, or when a new bundle or config folder is not found. The status bar shows what it is
doing (**Waiting for the language servers…**, then **Indexing the project…**), and a notification says how it ended:

- **Index rebuilt.**
- **Rebuild Index failed:** with the reason, when the build failed or did not finish within 120 s.
- **Lost the connection to** the host, when an SSH folder's machine stopped answering. Reconnect and run it again.

Running the command while a build is under way, from this command or from a **Go to** command that found no index,
joins that build instead of starting another.

A plugin command cannot send a language server a message, so the command writes a token to the `reindex` file of
the storage folder. Every running server of the plugin watches that file, answers in `reindex.ack`, rebuilds, and
writes the token to `reindex.done`, followed by `fail` and the reason when the build failed. This works in SSH folders: the servers run on the host, and the
command writes the file there.

Mayoi starts a language server when a file of its language opens. When no PHP, YAML, XML, Twig or JavaScript file
was opened in the folder since Mayoi started, there is no server to wait for, and the command builds the index
itself at once: it runs the servers' script once on the folder's machine, which writes the same files and ends. It
does the same when a server should be running but does not answer within 10 s. **Go to Route**, **Go to Class**,
**Go to Template** and **Go to Bundle** build the index this way when their list is missing, so they work in a
folder where no file was opened yet. A plugin cannot start a language server.

Intelephense keeps its own index of PHP code, which this command does not touch: see
[How indexing works](#how-indexing-works).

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
  { "key": "cmd+p", "command": "tabhan-symfony.openFile" }
]
```

Mayoi's Quick Open then has no shortcut; it stays in the **Go** menu and the command palette (⇧⌘P) as **Quick Open…**. Its `:line` and
`@symbol` forms are not in the plugin's box.

## Settings

Set these under `plugins.tabhan-symfony` in settings.json, or on the Plugins page of the settings window.

| Setting | Default | What it does |
| --- | --- | --- |
| `path` | `intelephense` | The Intelephense program, by name or path |
| `args` | `["--stdio"]` | Its arguments |
| `licenceKey` | empty | Intelephense licence key. Empty uses the free tier |
| `maxFileSize` | `5` | Largest PHP file that gets indexed, in MB (Intelephense's own default is 1) |
| `phpVersion` | empty | PHP version to check against, such as `8.3.0`. Empty uses Intelephense's default |
| `useGitignore` | `true` | Skip what Git ignores (`.gitignore` files, `.git/info/exclude`, global excludes), except the Composer vendor directory |
| `excludes` | `[]` | More glob patterns to skip, such as `**/var/**` |
| `storagePath` | `.mayoi/tabhan-symfony` | Where the index cache and the servers' script go, relative to the project or absolute |
| `autoExcludeCache` | `true` | Add the cache folder to `.git/info/exclude`, so Git ignores it |
| `maxMemory` | `0` | Node heap limit for Intelephense, in MB. `0` keeps Node's default |
| `javascriptPath` | `typescript-language-server` | The typescript-language-server program for JavaScript files, by name or path. When it is not found, only module names open |
| `javascriptArgs` | `["--stdio"]` | Its arguments |
| `tsserverPath` | empty | The `tsserver.js` of a TypeScript 5 or 6, when the project has none in `node_modules` and none is installed next to typescript-language-server |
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
to `.mayoi/tabhan-symfony/` in the project. Until that finishes, features that work within the current file are
available, but cross-file features are incomplete. Later starts read the cache and only parse the files that
changed. Mayoi tells the server when files change while you edit.

To see when indexing has finished, open **Plugins → Show Plugin Log** and look for
`Indexer: Indexing finished. N of N files indexed in X s.` Mayoi has no progress display for language servers.

Measured on a large real-world project (about 1 GB `vendor/`, Linux): the first index took about 1 min 45 s, with a
peak of about 3 GB of memory for the Intelephense process and a 160 MB cache. Later starts are ready in about 10 s.

To force a full reindex, delete `.mayoi/tabhan-symfony` in the project (on the SSH host for a remote folder), then
restart the server from **Plugins → Show Language Servers**. Restarting alone is enough after you change
`.gitignore` or the exclude settings.

## Free and paid features

The free tier covers everything listed at the top (and completion, which this plugin does not support yet). Rename, Go to Implementation, Go to Type Definition and code
actions need an Intelephense licence. Set `licenceKey` and Mayoi offers them when the server supports them.

## Development

```sh
npm test                 # manifest, resolver, Symfony servers and Intelephense smoke tests (needs intelephense)
node scripts/build.mjs   # rebuild plugin.json after editing anything under src/
mayoi plugin dev         # load the plugin from this folder; it reloads on save
```

In a local folder Mayoi runs each server's resolver as `node src/local/<mode>.cjs` (`localResolve`; no shell is
needed, so this works on Windows); for an SSH folder it runs as `node -e` through `resolve` and a small `sh`
launcher that finds node. The commands that run scripts use `sh` and fall back to `node` where there is none.
Windows is untested by the author.
The resolver is tabhan-php's `src/resolve.js`, the bundled `src/server/` (compressed) and `src/symfony.js`. It is
passed in arguments of 24,000 characters that a one-line script joins, because Linux limits one argument to
128 KiB. It writes the server script to the storage folder and starts it: `php` as a proxy in front of
Intelephense, `yaml` and `xml` as their own servers.

The servers answer from an index that they build when they start (the log says `indexed … config files`). They
keep what each file held in `index-<hash>.json` in the storage folder, so a later start reads only the files that
changed. No request waits for the index: until it is there, the Symfony answers are missing and PHP and JavaScript
answers come from Intelephense and typescript-language-server alone. When one of those two ends, the proxy starts
it again once and says so in the plugin log; when it ends again, only the Symfony answers remain until you restart
the server from **Plugins → Show Language Servers**.

Changes of tabhan-php are merged from its repository: `git fetch upstream && git merge upstream/develop`, then
`node scripts/build.mjs`. Plugin errors are under **Plugins → Show Plugin Log**.
