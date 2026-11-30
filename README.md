# tabhan-oro

A [Mayoi](https://github.com/sorrycc/Mayoi) plugin for OroCommerce / OroPlatform projects. It brings PHP language
support through the [Intelephense](https://intelephense.com) language server (free tier), navigation between Symfony
service configuration (YAML, XML and PHP) and PHP classes, and Oro-specific navigation.

It includes everything of [tabhan-symfony](https://github.com/tabhan/mayoi-symfony), from which it is forked, and so
of [tabhan-php](https://github.com/tabhan/mayoi-php): install **this plugin alone, not together with tabhan-symfony
or tabhan-php**. Mayoi runs one language server per language, and each of these plugins brings one for PHP.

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
  list the language servers write to `routes.json` in the storage folder, so open a PHP, YAML or XML file of the
  project first.

Oro's `oro_auto` and `oro_expose` imports (in `config/routing.yml`) load every bundle's
`Resources/config/oro/routing.yml`, as Oro's `OroAutoLoader` does, so the routes of Oro and project bundles are
known.

Routes added by other loaders that run code (custom loader types, routes built in PHP, bundles that load their own
routing files) are not known. Twig's `path()` is
not covered yet.

### Datagrids

Grids are read from every bundle's `Resources/config/oro/datagrids.yml` and from
`Resources/views/layouts/<theme>/config/datagrids.yml`. A grid defined in several files lists all of them.

- Go to Definition on `extends: other-grid` opens the other grid's definitions. Class names under
  `extended_entity_name`, `entity`, `from` (`table`) and `join` open the PHP class.
- Go to Definition on a grid name in Twig or PHP strings, or in YAML values (a layout's `grid_name`, `extends`)
  opens its definitions. A value that is a service, parameter or route keeps meaning that.
- Hover on a grid name shows the definition files and the `extends` chain.
- Go to Definition or Find References on a grid's name key under `datagrids:` (or on any use) lists the places that
  use it: `extends` values, layout YAML under `Resources/views/layouts`, Twig templates (bundle views) and PHP in
  `src/`. PHP in vendor bundles is not scanned.

### Operations and action groups

Operations and action groups are read from every bundle's `Resources/config/oro/actions.yml` (`operations:` and
`action_groups:`). A name defined in several files lists all of them.

- In `actions.yml`, Go to Definition on `extends` and `substitute_operation` opens the operation's definitions; on
  `action_group:` values and `action_groups:` lists, the action group's definitions; on items of `datagrids:` and
  `exclude_datagrids:`, the grids; on `routes:` and `exclude_routes:`, the routes. `replace:` lists option names,
  so it is not followed.
- Go to Definition on a quoted operation or action group name in Twig or PHP opens its definitions. Names written
  in capitals only (`DELETE`, `UPDATE`, `CLONE`) are not followed there; a service, parameter, route or grid of
  the same name wins.
- Hover shows the definition files and, for operations, the `extends` chain.
- Go to Definition or Find References on a name key under `operations:` or `action_groups:` lists the uses:
  `extends`, `substitute_operation`, `action_group` values and Twig and PHP strings (the same scan as grids).
  A name that is both an operation and an action group opens the operation in Twig and PHP.

### ACL resources

ACL ids are read from every bundle's `Resources/config/oro/acls.yml` (the keys under `acls:`) and from `#[Acl(id: ...)]`
attributes (also the legacy `@Acl(id="...")` annotation) in the PHP files of every bundle's `Controller/` folder,
including REST controllers no routing import reaches. An id defined in several places lists all of them.

- Go to Definition opens the definitions from `acl_resource`, `acl_resource_id` and `acl` values (a name, or a list
  such as `acl: [a, b]` or `acl_resource: [a]`), from `is_granted('id')` in Twig, layout YAML and expressions, and
  from `isGranted('id')`, `#[AclAncestor('id')]` and `#[IsGranted('id')]` in PHP.
- Only those calls and keys count; a plain string that looks like an ACL id is never an ACL. Arrays that start with
  a permission (`acl_resource: [EDIT, $.data]`, `[CREATE, 'entity:Class']`) and all-caps values (`VIEW`, `ALLOWED`)
  name no ACL. An id that is also a service, parameter, route, datagrid or operation keeps that meaning in Twig and
  PHP strings.
- Hover shows each definition's place and, where written, its type, permission and class.
- Go to Definition or Find References on an id's key in `acls.yml`, or on the id string of `#[Acl]`, lists the uses
  (YAML keys, Twig, PHP, controller attributes), found by the same lazy scan as grids and operations.
- In `acls.yml`, `bindings` items (`{ class: X, method: y }` or a block item) open the class and the method.

### Workflows

Workflows are read from every bundle's `Resources/config/oro/workflows.yml` and the files it imports
(`workflows/<name>.yml`, `workflows/<name>/steps.yml`, ...). A workflow is often split over several files; every part
(a key under `workflows:`) is a definition of the workflow.

- Inside a workflow, names are local to that workflow and are followed across all its files: `step_to` and
  `start_step` go to the step, `allowed_transitions` items go to the transition, `transition_definition` goes to the
  transition definition, `entity_attribute` goes to the attribute. Keys under `conditional_steps_to` go to steps.
  Another workflow that has a step of the same name is never mixed up with it.
- Imports follow Oro's semantics: `{ resource: f }` merges the file, `{ workflow: X, as: Y, replace: [...] }` and
  `{ resource: f, workflow: X, as: Y, replace: [...] }` merge the parts of X into Y. So a name used in Y also finds
  the steps and transitions of X (except the `section.name` paths in `replace`). A part of X itself still sees X only.
- `workflow: X` and `as: Y` in an import go to the workflow; `resource:` opens the file (also `@Bundle:path`).
- `init_routes` items go to routes and `init_datagrids` items to datagrids; `entity`, `init_entities`, `class` and
  `form_type` values go to classes, `transition_service` to services and `acl_resource` to ACL resources.
- A quoted string in Twig or PHP that equals a workflow name goes to the workflow, but only where no service, route,
  parameter, datagrid, operation or ACL claims it.
- Hover shows a workflow's definition files, or a step, transition, transition definition or attribute with its
  workflow and place.
- Go to Definition or Find References on a workflow key lists the parts, the imports that name it and the strings in
  Twig and PHP (same lazy scan as grids and operations); on a step, transition, definition or attribute key it lists
  its uses within the workflow.
- Not followed: `$.data` and `$attribute` paths, `@action` and `@condition` keys, `workflows.php`, translations,
  `form_options.attribute_fields`.

### Menus (navigation.yml)

Menus are read from every bundle's `Resources/config/oro/navigation.yml` (`navigation.menu_config.items` and `tree`,
`titles`). An item is often defined in one bundle and placed in the tree of another; all files count.

- In `tree`, an item key at any depth goes to its definitions under `items` in all files (nothing when the item is
  not defined). A menu name directly under `tree` goes to every tree root of that name.
- In `items`, Go to Definition on an item key lists its places: the tree placements and the definitions.
- `route:` values and the keys of `titles` go to the route.
- `extras.routes` entries: a full route name goes to the route. A pattern (`oro_user_role_*`, or a regex such as
  `/^oro_user_\w+$/`) goes nowhere, but hover shows how many route names it matches and the first ten. Matching is
  Oro's (`RoutePatternVoter`): `*` stands for `\w+` and the pattern is anchored; a regex starts with `/` and ends
  with the only closing `/`.
- `acl_resource_id` goes to the ACL, `template:` values to the template, as before.
- In Twig, the menu name in `oro_menu_render('name')` and `oro_menu_get('name')` (also the first item of an array
  argument) goes to the tree roots of that name; inside these functions it is always a menu, whatever else is
  called the same. Elsewhere, menu and item names count only inside navigation.yml.
- Hover shows an item's definitions with route and label key and the menus it is placed in, or a menu's tree roots.
- Find References on a menu name lists the tree roots and the Twig render calls; on an item key, its placements and
  definitions.
- Not covered: PHP menu builders and providers, `uri`, `scope_type`, labels (translations), completion.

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
- **Find References** on a template name lists the templates and the `src/` PHP files that use that template; on a
  route name in `path()` / `url()`, the templates that link to it.
- Hover shows the files a template name loads, and the method behind a function, filter or test.
- **Toggle Twig Comment** (⌘⌥/, Ctrl+Alt+/) wraps the selected lines in `{# #}`, or unwraps them. Mayoi's own Toggle
  Line Comment (⌘/) has no Twig comment.

Not covered yet: blocks and macros, variables, and functions defined by Twig itself in its parser (`block`, `parent`).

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

- Node.js 18 or later. It does not have to be on the editor's `PATH`: the plugin also finds nvm (default alias), volta, fnm and asdf installs
- Intelephense: `npm install -g intelephense`

If Intelephense is missing, Mayoi shows `npm install -g intelephense` when you open a PHP file. The YAML and XML
features need only Node.js.

## Install

If tabhan-symfony or tabhan-php is installed, remove it first (`mayoi plugin remove tabhan-symfony`,
`mayoi plugin remove tabhan-php`), then:

```sh
mayoi plugin install tabhan/mayoi-oro
```

Installed this way, `mayoi plugin update tabhan-oro` brings the latest release: the `main` branch only ever holds
released versions. Other choices:

- `mayoi plugin install tabhan/mayoi-oro@v0.1.0` stays on that release; `update` does not move it.
- `mayoi plugin install tabhan/mayoi-oro@develop` follows the development branch, which may be unstable.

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

The list is made on the folder's machine (the SSH host for a remote folder) the first time you use a command, and
again in the background once it is a minute old. Search ranks as Quick Open does: the file name first, so
`Order.php` puts a file of exactly that name on top, and a folder narrows it, as `Entity/Order`. With nothing typed,
the files you opened recently come first.

To use ⌘P (or ⌘N) for it instead of Mayoi's own Quick Open (or New File), bind it in `keybindings.json`
(**File → Open Keyboard Shortcuts (JSON)**, or `keybindings.json` at the bottom of the settings sidebar):

```json
[
  { "key": "cmd+p", "command": "tabhan-oro.openFile" }
]
```

Mayoi's Quick Open then has no shortcut; it stays in the **Go** menu and the command palette (⇧⌘P) as **Quick Open…**. Its `:line` and
`@symbol` forms are not in the plugin's box.

## Settings

Set these under `plugins.tabhan-oro` in settings.json, or on the Plugins page of the settings window.

| Setting | Default | What it does |
| --- | --- | --- |
| `path` | `intelephense` | The Intelephense program, by name or path |
| `args` | `["--stdio"]` | Its arguments |
| `licenceKey` | empty | Intelephense licence key. Empty uses the free tier |
| `maxFileSize` | `5` | Largest PHP file that gets indexed, in MB (Intelephense's own default is 1) |
| `phpVersion` | empty | PHP version to check against, such as `8.3.0`. Empty uses Intelephense's default |
| `useGitignore` | `true` | Skip what Git ignores (`.gitignore` files, `.git/info/exclude`, global excludes), except the Composer vendor directory |
| `excludes` | `[]` | More glob patterns to skip, such as `**/var/**` |
| `storagePath` | `.mayoi/tabhan-oro` | Where the index cache and the servers' script go, relative to the project or absolute |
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
to `.mayoi/tabhan-oro/` in the project. Until that finishes, features that work within the current file are
available, but cross-file features are incomplete. Later starts read the cache and only parse the files that
changed. Mayoi tells the server when files change while you edit.

To see when indexing has finished, open **Plugins → Show Plugin Log** and look for
`Indexer: Indexing finished. N of N files indexed in X s.` Mayoi has no progress display for language servers.

Measured on a large real-world project (about 1 GB `vendor/`, Linux): the first index took about 1 min 45 s, with a
peak of about 3 GB of memory for the Intelephense process and a 160 MB cache. Later starts are ready in about 10 s.

To force a full reindex, delete `.mayoi/tabhan-oro` in the project (on the SSH host for a remote folder), then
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

Mayoi runs each server's resolver as `node -e` on the machine where the folder is, so it also runs on SSH hosts.
The resolver is tabhan-php's `src/resolve.js`, the bundled `src/server/` (compressed) and `src/symfony.js`. It writes
the server script to the storage folder and starts it: `php` as a proxy in front of Intelephense, `yaml` and `xml`
as their own servers.

Changes of tabhan-symfony are merged from its repository: `git fetch upstream && git merge upstream/develop`, then
`node scripts/build.mjs`. The Oro behaviour lives in `src/server/platform.js`, tabhan-symfony's extension point. Plugin errors are under **Plugins → Show Plugin Log**.
