# tabhan-oro

A [Mayoi](https://github.com/sorrycc/Mayoi) plugin for OroCommerce / OroPlatform projects. Click a name in an Oro
config file, a Twig template or a PHP string, and the editor takes you to what it names: the datagrid, the
operation, the ACL resource, the workflow step, the layout block, the system configuration field, the PHP class.
It also brings PHP language support through [Intelephense](https://intelephense.com) (free tier) and navigation for
Symfony services, routes and Twig. Everything is read from the files: `bin/console` is never run, so it works
without a database or a warm cache, in local folders and in SSH folders.

It includes everything of [tabhan-symfony](https://github.com/tabhan/mayoi-symfony) and of
[tabhan-php](https://github.com/tabhan/mayoi-php). Install **this plugin alone, not together with tabhan-symfony or
tabhan-php**: Mayoi runs one language server per language, and each of the three brings one for PHP.

**Contents:** [Install](#install) · [Shortcuts](#shortcuts) · [What you can click](#what-you-can-click) ·
[PHP](#php) · [Symfony](#symfony) · [OroCommerce](#orocommerce) · [Translations](#translations) ·
[JavaScript](#javascript) · [Rebuild Index](#rebuild-index) · [Open files in vendor](#open-files-in-vendor) ·
[Limitations](#limitations) · [Settings](#settings) · [How indexing works](#how-indexing-works) ·
[Development](#development)

## Install

### Prerequisites

- Mayoi 0.23.0 or later. The PHP file icon needs a Mayoi release after 0.23.6; older versions ignore it.
- Node.js 18 or later. It does not have to be on the editor's `PATH`: the plugin also finds nvm (default alias),
  volta, fnm and asdf installs. On **Windows** (local folders) it must be on the `PATH` as `node`, which the Node
  installer and nvm-windows do; the plugin also tries nvm-windows' and the installer's folders for its own commands.
- **Required**, the two language servers the plugin builds on, in one command:

  ```sh
  npm install -g intelephense typescript-language-server typescript@5
  ```

  `typescript@5`: TypeScript 7 no longer ships the `tsserver.js` that typescript-language-server runs. A project
  with its own TypeScript 5 or 6 in `node_modules` uses that one.

  Intelephense serves PHP files; typescript-language-server (with TypeScript) serves JavaScript files.

Install Node.js and both servers on **every machine that holds the project files**: your own machine for local
folders, and each SSH host you open folders on (run the command there, in an SSH shell). The servers run where the
files are, not where the editor is.

If one of them is missing, the plugin still starts, but that language is half served:

| Missing | What still works | What does not |
| --- | --- | --- |
| Intelephense | Oro and Symfony names in PHP strings | Everything else in PHP files: classes, methods, types, hover, references, problems |
| typescript-language-server | JS module names, translations, `routing.generate()` | Everything else in JS files: variables, functions, members, hover, references, problems |

**The plugin offers to install what is missing.** When a folder with a `composer.json` opens, it looks for both
servers on the folder's machine, where the servers would look: in the folder of the `node` it finds (nvm, volta,
fnm and asdf included), then on the `PATH`. If one is not there, a notification says so, for example "Intelephense
and typescript-language-server are not installed on devbox. PHP and JavaScript support needs them.", with an
**Install** button. The button runs `npm install -g` with the missing packages on that machine (the SSH host for a
remote folder), shows a spinner while npm runs, and shows npm's error if it fails. Afterwards, restart the servers
from **Plugins → Show Language Servers** (the notification opens that list), or reopen the folder: a plugin cannot
restart a language server itself.

- The notification is a toast that goes away after 20 seconds. If you did not answer it, it comes back the next time
  you open the folder in a new Mayoi session, three times in all for the same missing servers. **Install Missing
  Language Servers** in the command palette checks again at any time.
- A folder without `composer.json` is not checked when it opens. There the plugin looks only once you open a PHP or
  JavaScript file, and only for the server of that file.
- With the `path` or `javascriptPath` setting naming another program or path, the plugin checks that one and only
  reports it missing. It never installs over your own choice.
- Without npm on that machine, the notification shows the command to run instead.

### Install the plugin

If tabhan-symfony or tabhan-php is installed, remove it first:

```sh
mayoi plugin remove tabhan-symfony
mayoi plugin remove tabhan-php
```

Then:

```sh
mayoi plugin install tabhan/mayoi-oro
```

`mayoi plugin update tabhan-oro` then brings the latest release: the `main` branch only ever holds released
versions. Other choices:

- `mayoi plugin install tabhan/mayoi-oro@v0.1.0` stays on that release; `update` does not move it.
- `mayoi plugin install tabhan/mayoi-oro@develop` follows the development branch, which may be unstable.

## Shortcuts

| Action | Mac | Windows / Linux |
| --- | --- | --- |
| **Go to Definition** | ⌘-click the name, or F12 | Ctrl-click the name, or F12 |
| **Hover** | Rest the pointer on the name, or ⌘K ⌘I | Rest the pointer on the name, or Ctrl+K Ctrl+I |
| **Find References** | ⇧F12 | Shift+F12 |
| **Go Back** / **Go Forward** | ⌃- / ⌃⇧- | Alt+Left / Alt+Right |
| **Go to Oro Definition**: search definitions, routes, bundles, templates, JS modules, PHP classes, translations and files (vendor included) | ⌘; | Ctrl+; |
| **Rebuild Index**: read the project again now | ⇧⌘; | Ctrl+Shift+; |
| **Toggle Twig Comment** | ⌥⌘/ | Ctrl+Alt+/ |
| Command palette | ⇧⌘P | Ctrl+Shift+P |

Go to Definition, Show Hover, Find References, Go Back and Go Forward are Mayoi's own commands, also in the **Go**
menu. Go to Oro Definition, Rebuild Index and Toggle Twig Comment are this plugin's commands; each is in the command
palette under the name shown.

Two rules hold everywhere below:

1. **On a use, Go to Definition opens the definition.** When there are several (a grid overridden in three
   bundles), Mayoi shows a list: ↑ ↓ choose, Return opens, Esc stays.
2. **On the definition itself, Go to Definition lists the uses.** Click the key that defines a datagrid, an
   operation, an ACL resource, a workflow step, a layout block or a config field, and you get every place that
   uses it. Find References gives the same list from anywhere.

Hover shows the same facts without leaving the file.

## What you can click

The examples in this guide are real files of OroCommerce 7.0, so you can open them in your own project with
**Go to Oro Definition** (⌘; / Ctrl+;, then **File (incl. vendor)**). Paths starting with `ShoppingListBundle/`,
`CheckoutBundle/`, `OrderBundle/`, `ProductBundle/` or `UPSBundle/` are
under `vendor/oro/commerce/src/Oro/Bundle/`; paths starting with `platform/` are under
`vendor/oro/platform/src/Oro/Bundle/`. In the snippets, `# ← ` marks the name to click and says where it goes;
lines not needed for the example are left out.

| In this file | Click | Goes to | Section |
| --- | --- | --- | --- |
| Service config (YAML, XML, PHP) | Class, `@service`, `%parameter%`, method, imported file | Class, service definition, parameter, method, file | [Services](#services) |
| Routing files, PHP, Twig | Route name, `controller` | The route's attribute or routing key; the controller method | [Routes](#routes), [Oro routing](#routing-oro_auto) |
| Any file | A name ending in `.twig` | The template | [Twig](#twig) |
| Twig templates | Function, filter, test | The PHP method behind it | [Twig](#twig) |
| Twig templates | The first line of the file | The template it overrides, or its override; ⇧F12 / Shift+F12 lists the controllers and templates that use it | [Bundles](#bundles) |
| Controllers | `#[Layout]` | The layout update folder of the action's route | [Bundles](#bundles) |
| PHP files | `'@OroTagBundle/Resources/...'`, `'bundles/oroups/img/...'` | The bundle's file; its public file | [Bundles](#bundles) |
| Entity classes, a class name in YAML | Hover, ⇧F12 / Shift+F12 on `class ShoppingList` | Every Oro config that names the entity: grids, API, search, ACL, workflows, operations, features | [Bundles](#bundles) |
| A bundle's class, `bundles.yml` | Hover on `class OroShoppingListBundle` | What the bundle holds: config files, migrations, layout themes | [Bundles](#bundles) |
| `datagrids.yml` | `extends`, entity classes, `type` names | The grid, the class, the PHP class of the type | [Datagrids](#datagrids), [types](#datagrid-type-names) |
| `actions.yml` | `extends`, `action_group`, `datagrids`, `routes`, `acl_resource` | Operation, action group, grid, route, ACL | [Operations](#operations-and-action-groups) |
| `actions.yml`, workflows, `processes.yml` | `'@call_service_method'`, `'@equal'` and other `@` keys | The PHP class of the action or condition | [Actions and conditions](#action-and-condition-keys) |
| `acls.yml`, PHP attributes, `is_granted()` | ACL id, `category`, `bindings` | The ACL resource, the category, the class and method | [ACL resources](#acl-resources) |
| Workflow files | Steps, transitions, definitions, attributes, imports | The part of the same workflow, in any of its files | [Workflows](#workflows) |
| `navigation.yml`, `oro_menu_render()` | Menu, item, `route`, `acl_resource_id` | Tree roots, item definitions, route, ACL | [Menus](#menus-navigationyml) |
| `api.yml`, `api_frontend.yml` | Entity, field, `property_path`, `target_class` | Class, property, other configs of the entity | [API](docs/api.md) |
| Layout updates, `theme.yml`, block themes | Import, block id, `blockType`, theme, `{% block _x_widget %}` | Import folder, where the block is added, block type class, `theme.yml` | [Layouts](docs/layouts.md) |
| `jsmodules.yml`, `assets.yml`, Twig | JS module name, `bundles/...` path | The JS, SCSS or image file | [JS modules](docs/layouts.md#js-modules-and-assets) |
| JavaScript files | Module name in `import`, `require()`, `define([...])`; `routing.generate('route')` | The module's file; the route | [JavaScript](#javascript) |
| JavaScript files | An imported name (`localeSettings`) and a member of it (`.getNumberFormats`) | The declaration in the module's file | [JavaScript](#javascript) |
| YAML, Twig, PHP, JavaScript, HTML templates | A translation key: `label: oro.user.first_name.label`, `'key'\|trans`, `->trans('key')`, `__('key')` | The key's line in the translation file, every locale | [Translations](#translations) |
| `Resources/translations/*.yml` | A key | The places that use it | [Translations](#translations) |
| `system_configuration.yml`, `oro_config_value()`, `->get()` | Field, group | The field, the group, its uses | [System configuration](#system-configuration) |
| `features.yml`, `feature_enabled()` | Feature, toggle, and each listed item | The feature, the field, the route, grid, operation, workflow | [Features](#features) |
| `placeholders.yml`, `{% placeholder %}` | Placeholder, item, `applicable` | Placeholder, item, service and method | [Placeholders](#placeholders) |
| `search.yml`, `processes.yml`, `dashboards.yml`, ... | Classes, routes, templates, names | What they name | [Other config files](#other-config-files) |
| Anywhere | **Go to Oro Definition** | A picker over grids, operations, ACLs, workflows, menus, routes, bundles, templates, JS modules, PHP classes and translations | [Picker](#go-to-oro-definition) |

## PHP

Intelephense answers in PHP files: Go to Definition on a class name, `use` statement, type, method or PHPDoc type;
hover; Find References; diagnostics; document and workspace symbols; formatting; signature help.

The plugin adds its own lookups on top, in two places only: the **name of a class or method declaration**, and
**string literals** (`'shopping-list-grid'`, `'oro_shopping_list_view'`). Everything else goes to Intelephense
unchanged.

Completion is not supported: in Mayoi 0.23.x, **Complete Word** does not show Intelephense's completions in this
setup, and Mayoi drops the `use` statements completions carry.

The free tier of Intelephense covers all of the above. Rename, Go to Implementation, Go to Type Definition and
code actions need an Intelephense licence: set `licenceKey` and Mayoi offers them.

## Symfony

### Services

Works in service config files: `.yaml` / `.yml`, `.xml` and PHP `ContainerConfigurator` files.

```yaml
# ShoppingListBundle/Resources/config/services.yml
services:
    oro_shopping_list.manager.shopping_list:           # ← the class of this service (ShoppingListManager)
        class: 'Oro\Bundle\ShoppingListBundle\Manager\ShoppingListManager'   # ← the PHP class
        arguments:
            - "@oro_security.token_accessor"           # ← where that service is defined (SecurityBundle services.yml)
```

| Click | Goes to |
| --- | --- |
| A class name (`class: App\Foo`, a class-named service id, `class="..."`, `Foo::class`) | The PHP class |
| A service reference (`'@app.mailer'`, `!service`, `alias`, `parent`, `decorates`, `<argument type="service" id>`, `service('...')`) | Where that service is defined, in any of the three formats; overrides are all listed |
| A service id being defined (`app.mailer:`, `<service id="app.mailer">`) | The class of that service, following aliases and parents |
| `%parameter%`, `param('...')` | Where the parameter is defined |
| A method in `calls`, `factory` or `<call method>` | The method in the service's class or its parents |
| `imports` / `resource` file paths, including `@SomeBundle/...` | The file |

- **Hover** on a service shows its class and where it is defined.
- **Find References** on a service or parameter lists its definition and every config file that uses it.

From PHP back to the config:

```php
// ShoppingListBundle/Manager/ShoppingListManager.php
class ShoppingListManager      // click "ShoppingListManager": lists the services.yml entries of this class
```

- On a class declaration name, Go to Definition lists the config entries of the class: services with that class,
  class-named aliases, and the `resource:` (prototype) entry that registers it. Hover and Find References add the
  same list to Intelephense's answers.
- On a string that is a known service id or parameter (`$container->get('app.mailer')`,
  `getParameter('app.locale')`), Go to Definition opens its definition.

### Routes

Routes are found the way Symfony loads them: from the root routing files (`config/routes.yaml`, `config/routes/**`,
`config/routing*.yml`, `app/config/routing*.yml`) down their `resource` imports, in YAML, XML and PHP
(`RoutingConfigurator`), and from `#[Route]` attributes and `@Route` annotations in the controllers those imports
load. Every `prefix` and `name_prefix` on the way is applied. A routing file that nothing imports is not read.

```yaml
# ShoppingListBundle/Resources/config/oro/navigation.yml
            shopping_list:
                route: 'oro_shopping_list_index'       # ← #[Route] of ShoppingListController::indexAction
```

```twig
{# ShoppingListBundle/Resources/views/ShoppingList/view.html.twig #}
'indexPath': path('oro_shopping_list_index'),
```

Click **`oro_shopping_list_index`** in either: both open `ShoppingListController.php` at the `#[Route]` attribute.

- A route name is followed in PHP (`generateUrl('...')`, `redirectToRoute('...')`, `->generate('...')` and any
  string that is a known route name), in Twig (`path('...')`, `url('...')`) and in YAML and XML values.
- In a routing file, a route's name key opens its controller method; `controller` / `_controller` opens the method;
  `resource:` opens the file.
- On a controller method's name in PHP, hover lists its routes (name, methods, full path) and Go to Definition
  lists the routing-file routes that point to it.
- **Hover** on a route name shows its methods, full path, controller and where it is defined. For example
  `oro_shopping_list_view` shows `/shoppinglist/view/{id}` and `ShoppingListController::viewAction`.
- **Find References** on a route name lists its definition and the templates that link to it.
- **Go to Oro Definition** (⌘; on Mac, Ctrl+; on Windows/Linux), then **route**, searches every route by name or
  path and opens its definition. See [Go to Oro Definition](#go-to-oro-definition).

### Twig

Mayoi highlights `.twig` files already. The plugin adds a language server for them.

```twig
{# ShoppingListBundle/Resources/views/ShoppingList/index.html.twig #}
{% extends '@OroUI/actions/index.html.twig' %}
```

Click **`@OroUI/actions/index.html.twig`**: opens `platform/UIBundle/Resources/views/actions/index.html.twig`.

```twig
{# platform/UIBundle/Resources/views/Default/index.html.twig #}
{% if oro_config_value('oro_ui.navbar_position') != 'top' %}
```

Click **`oro_config_value`**: opens `ConfigExtension::getConfigValue()` in
`platform/ConfigBundle/Twig/ConfigExtension.php`. (Click the string instead to open the
[system configuration field](#system-configuration).)

- **Template names** (any string ending in `.twig`, in templates, PHP, YAML and XML): `@Acme/...` looks in
  `templates/bundles/AcmeBundle/` (an override, listed first, as Twig uses it) and in the bundle's
  `Resources/views/` or `templates/`; `@!Acme/...` skips overrides; `AcmeBundle:Dir:file.html.twig` and the `paths`
  of the Twig config are understood; other names are under `templates/`.
- **Functions, filters and tests** (`foo()`, `|bar`, `is baz`) open the PHP method that implements them, found in
  the Twig extensions (`new TwigFunction|TwigFilter|TwigTest(...)` and `#[AsTwigFunction]`-style attributes) of the
  folders named like `Twig` in `src/` and the vendor directory.
- **Find References** on a template name lists the templates and the PHP files that use it: the PHP files of
  `src/` and the controllers of every bundle.
- **Hover** shows the files a template name loads, and the method behind a function, filter or test.
- **The first line of a template stands for the file itself**: from there you reach the template it overrides and
  the controllers that render it. See [Bundles](#bundles).
- **Toggle Twig Comment** (⌥⌘/ on Mac, Ctrl+Alt+/ on Windows/Linux) wraps the selected lines in `{# #}`, or
  unwraps them. Mayoi's own Toggle Line Comment has no Twig comment.

## OroCommerce

### Routing (`oro_auto`)

```yaml
# config/routing.yml
oro_auto_routing:
    resource: .
    type:     oro_auto

oro_expose:
    resource: .
    type:     oro_expose
```

These two imports make Oro load `Resources/config/oro/routing.yml` from every bundle. The plugin does the same, so
the routes of all Oro bundles and of your own bundles are known to everything in [Routes](#routes): click a route
name anywhere, or search them with **Go to Oro Definition** (⌘; / Ctrl+;). There is nothing to click on the import itself.

### Datagrids

Grids are read from every bundle's `Resources/config/oro/datagrids.yml` and from
`Resources/views/layouts/<theme>/config/datagrids.yml`. A grid defined in several files lists all of them.

```yaml
# ShoppingListBundle/Resources/config/oro/datagrids.yml
datagrids:
    base-shopping-list-grid:                 # ← lists the uses: the three grids that extend it
        acl_resource: oro_shopping_list_view # ← the ACL resource (#[Acl] in ShoppingListController.php)
        extended_entity_name: 'Oro\Bundle\ShoppingListBundle\Entity\ShoppingList'   # ← the PHP class
        source:
            type:         orm                # ← OrmDatasource.php (see "Datagrid type names")
            query:
                from:
                    - { table: 'Oro\Bundle\ShoppingListBundle\Entity\ShoppingList', alias: shopping_list }   # ← the class
    shopping-list-grid:
        extends: base-shopping-list-grid     # ← the grid above (line 2)
```

Uses of a grid name outside `datagrids.yml`:

```twig
{# ShoppingListBundle/Resources/views/ShoppingList/index.html.twig #}
{% set gridName = 'shopping-list-grid' %}
```

```yaml
# ShoppingListBundle/Resources/views/layouts/default/oro_shopping_list_frontend_view/layout.yml
        - '@setOption':
            id: datagrid
            optionName: grid_name
            optionValue: frontend-customer-user-shopping-list-grid   # ← the grid in layouts/default/config/datagrids.yml
```

- Class names under `extended_entity_name`, `entity`, `from` (`table`) and `join` open the PHP class.
- A grid name is followed in Twig and PHP strings and in YAML values. A value that is a service, parameter or route
  keeps meaning that.
- **Hover** shows the definition files and the `extends` chain.
- **Uses** of a grid (rule 2): `extends` values, layout YAML under `Resources/views/layouts`, Twig templates of
  bundles, and PHP in `src/`.

### Operations and action groups

Read from every bundle's `Resources/config/oro/actions.yml` (`operations:` and `action_groups:`), and the files it
imports. A name defined in several files lists all of them.

```yaml
# ShoppingListBundle/Resources/config/oro/actions.yml
operations:
    oro_shoppinglist_createorder:
        routes:
            - oro_shopping_list_view              # ← the route
        acl_resource: oro_order_create            # ← the ACL resource (#[Acl] in OrderController.php)

    oro_shoppinglist_frontend_addlineitem:
        extends: oro_shoppinglist_lineitem_base   # ← the operation below
        datagrids:
            - frontend-product-search-grid        # ← the grid (every bundle that defines it)
        actions:
            - '@run_action_group':                # ← RunActionGroup.php (see "Action and condition keys")
                action_group: oro_shoppinglist_frontend_addlineitem   # ← the action group, under action_groups:

    oro_shoppinglist_lineitem_base:               # ← lists the uses: the three operations that extend it
        label: ' '
```

- In `actions.yml`: `extends` and `substitute_operation` go to the operation; `action_group:` values and
  `action_groups:` lists to the action group; items of `datagrids:` and `exclude_datagrids:` to the grid; items of
  `routes:` and `exclude_routes:` to the route.
- A quoted operation or action group name in Twig or PHP opens its definitions. Names written in capitals only
  (`DELETE`, `UPDATE`, `CLONE`) are not followed there; inside `actions.yml`, `extends: DELETE` lists every
  bundle's `DELETE`.
- **Hover** shows the definition files and, for operations, the `extends` chain.
- **Uses** (rule 2): `extends`, `substitute_operation`, `action_group` values, and Twig and PHP strings.

### ACL resources

ACL ids are read from every bundle's `Resources/config/oro/acls.yml` and from `#[Acl(id: ...)]` attributes (also
the legacy `@Acl(id="...")` annotation) in the PHP files of every bundle's `Controller/` folder.

```yaml
# ShoppingListBundle/Resources/config/oro/acls.yml
acls:
    oro_shopping_list_frontend_view:              # ← lists the uses: navigation, api, datagrids, controllers
        type: entity
        class: Oro\Bundle\ShoppingListBundle\Entity\ShoppingList   # ← the PHP class
        permission: VIEW
        category: "shopping"                      # ← the category in acl_categories.yml
```

```php
// ShoppingListBundle/Controller/ShoppingListController.php
#[Acl(id: 'oro_shopping_list_view', type: 'entity', class: ShoppingList::class, permission: 'VIEW')]
public function viewAction(ShoppingList $shoppingList)
// ...
#[AclAncestor('oro_shopping_list_view')]
public function infoAction(ShoppingList $shoppingList)
```

Click **`oro_shopping_list_view`** in `#[AclAncestor]`: opens the `#[Acl]` line. Click it in `#[Acl]`: lists the
uses (the datagrids that set `acl_resource`, the `#[AclAncestor]` attributes).

```twig
{# ShoppingListBundle/Resources/views/ShoppingList/Frontend/buttons.html.twig #}
... feature_enabled('shopping_list_create') and is_granted('oro_shopping_list_frontend_create')
```

Click **`oro_shopping_list_frontend_create`**: opens its `#[Acl]` in `Controller/Frontend/ShoppingListController.php`.

- An id is followed from `acl_resource`, `acl_resource_id` and `acl` values (a name, or a list such as
  `acl: [a, b]`), from `is_granted('id')` in Twig, layout YAML and expressions, and from `isGranted('id')`,
  `#[AclAncestor('id')]` and `#[IsGranted('id')]` in PHP.
- Only those keys and calls count: a plain string that looks like an ACL id is never an ACL. Arrays that start
  with a permission (`acl_resource: [CREATE, entity:Oro\...\LineItem]`) and all-caps values (`VIEW`) name no ACL.
- In `acls.yml`, `bindings` items (`{ class: X, method: y }`) open the class and the method.
- **Hover** shows each definition's place and, where written, its type, permission and class.

### Workflows

Workflows are read from every bundle's `Resources/config/oro/workflows.yml` and the files it imports. A workflow is
often split over several files; every part is a definition of the workflow, and names inside it are followed
across all its files.

```yaml
# CheckoutBundle/Resources/config/oro/workflows/b2b_flow_checkout/steps.yml
workflows:
    b2b_flow_checkout:                           # ← lists the parts of the workflow and the imports that name it
        steps:
            enter_credentials_step:              # ← lists the uses: step_to and conditional_steps_to in transitions.yml
                allowed_transitions:
                    - back_to_enter_credentials  # ← the transition, in transitions.yml
```

```yaml
# CheckoutBundle/Resources/config/oro/workflows/b2b_flow_checkout/transitions.yml
imports:
    - { resource: '../includes/base_transitions.yml' }   # ← the file
workflows:
    b2b_flow_checkout:
        transitions:
            __start__:
                step_to: enter_billing_address   # ← the step, in steps.yml
                conditional_steps_to:
                    enter_credentials_step:      # ← the step, in steps.yml
                        conditions:
                            '@or':               # ← Orx.php (see "Action and condition keys")
```

```yaml
# CheckoutBundle/Resources/config/oro/workflows/includes/base_transitions.yml
                transition_service: 'oro_checkout.workflow.base_transition.start'   # ← the service definition
                init_routes:
                    - oro_shopping_list_frontend_view                              # ← the route
```

- Local names: `step_to`, `start_step` and the keys under `conditional_steps_to` go to the step;
  `allowed_transitions` items to the transition; `transition_definition` to the transition definition;
  `entity_attribute` to the attribute, when the workflow declares it under `attributes:`. A step of the same name
  in another workflow is never mixed up with it.
- Other values: `init_routes` items go to routes and `init_datagrids` items to datagrids; `entity`,
  `init_entities`, `class` and `form_type` to classes; `transition_service` to services; `acl_resource` to ACL
  resources.
- Imports follow Oro's semantics. `{ resource: f }` merges the file. `{ resource: f, workflow: X, as: Y,
  replace: [...] }` merges the parts of X into Y, so a name used in Y also finds the steps and transitions of X.
  In such an import, `workflow:` and `as:` go to the workflow, `resource:` opens the file (also `@Bundle:path`).
  See the first line of `CheckoutBundle/Resources/config/oro/workflows/b2b_flow_checkout_single_page.yml`.
- A quoted string in Twig or PHP that equals a workflow name goes to the workflow, when nothing else (service,
  route, parameter, grid, operation, ACL) has that name.
- **Hover** shows a workflow's definition files, or a step, transition, transition definition or attribute with
  its workflow and place.

### Menus (`navigation.yml`)

Menus are read from every bundle's `Resources/config/oro/navigation.yml`. An item is often defined in one bundle
and placed in the tree of another; all files count.

```yaml
# ShoppingListBundle/Resources/config/oro/navigation.yml
navigation:
    menu_config:
        items:
            shopping_list:                        # ← lists its places: this definition and the tree placement
                route: 'oro_shopping_list_index'  # ← the route
            frontend_shopping_lists:
                acl_resource_id: 'oro_shopping_list_frontend_view'   # ← the ACL resource in acls.yml
                extras:
                    routes:
                        - 'oro_shopping_list_frontend_update'        # ← the route
                    condition: "config_value('oro_shopping_list.shopping_list_limit') != 1"   # ← the config field
        tree:
            application_menu:                     # ← every tree root named application_menu, in all bundles
                children:
                    sales_tab:                    # ← the definitions of the item (four bundles define it)
                        children:
                            shopping_list: ~      # ← the item under items: above
    titles:
        oro_shopping_list_view: '%label%'         # ← the route
```

```twig
{# platform/NavigationBundle/Resources/views/ApplicationMenu/applicationMenu.html.twig #}
{{ oro_menu_render('application_menu') }}
```

Click **`application_menu`**: lists the tree roots of that menu in every `navigation.yml`.

- `extras.routes`: a full route name goes to the route. A pattern goes nowhere, but hover lists the matching
  routes: on `routes: ['oro_user_role_*']` in `platform/UserBundle/Resources/config/oro/navigation.yml` it shows
  the four `oro_user_role_...` routes. Matching is Oro's (`*` stands for `\w+`; a regex starts and ends with `/`).
- In Twig, the menu name in `oro_menu_render('name')` and `oro_menu_get('name')` is always a menu. Elsewhere, menu
  and item names count only inside `navigation.yml`.
- **Hover** shows an item's definitions with route and label key and the menus it is placed in, or a menu's tree
  roots.
- **Find References** on a menu name lists the tree roots and the Twig render calls; on an item key, its
  placements and definitions.

### API configuration

In `api.yml`, `api_frontend.yml` and other `api_*.yml` files: entity keys open the class and the other files that
configure the entity; field names and each segment of a `property_path` open the property of the entity class;
`target_class`, `form_type`, `documentation_resource`, `form_event_subscriber` and `acl_resource` open what they
name; hover explains actions and sub-resources with their URLs.

```yaml
# ShoppingListBundle/Resources/config/oro/api_frontend.yml
            fields:
                name:                            # ← the property it maps to: ShoppingList::$label
                    property_path: label         # ← ShoppingList::$label
```

Full guide with examples: **[docs/api.md](docs/api.md)**.

### Layouts, themes, JS modules and assets

In layout updates (`Resources/views/layouts/<theme>/`): imports open the import folder's layout file; block ids
(`parentId`, `siblingId`, `id`, `tree:` keys) go to where the block is added; `blockType` opens the block type
class; `themes:` opens the template; `parent:` in `theme.yml` opens the parent theme. In Twig block themes,
`{% block _<block id>_widget %}` goes to where the block is added. In `jsmodules.yml`, `assets.yml`, Twig and
other YAML, JS module names (`oroui/js/...`) and `bundles/...` paths open the file.

```yaml
# ShoppingListBundle/Resources/views/layouts/default/oro_shopping_list_frontend_view/layout.yml
        - '@add':
            id: no_shopping_lists                # ← lists every place that adds or uses the block
            parentId: page_content               # ← where the block is added (UIBundle page/layout.yml)
            blockType: block                     # ← the block type class: BaseType.php
```

Full guide with examples: **[docs/layouts.md](docs/layouts.md)**.

### System configuration

Fields and groups come from `system_configuration.yml`. A field `oro_shopping_list.shopping_list_limit` is also
the setting `shopping_list_limit` of the bundle's `DependencyInjection/Configuration.php`
(`SettingsBuilder::append`).

```yaml
# ShoppingListBundle/Resources/config/oro/system_configuration.yml
system_configuration:
    groups:
        shopping_list_limit_section:                      # ← lists where the group is used
            title: oro.shoppinglist.system_configuration.groups.shopping_list_limit.title
    fields:
        oro_shopping_list.shopping_list_limit:            # ← lists where the field is used
            data_type: integer
            type: Symfony\Component\Form\Extension\Core\Type\IntegerType   # ← the form type class
    tree:
        system_configuration:
            commerce:
                children:
                    sales:                                # ← the group (defined in another bundle)
                        children:
                            shopping_list:
                                children:
                                    shopping_list_limit_section:                        # ← the group above
                                        children:
                                            - oro_shopping_list.shopping_list_limit     # ← the field above
```

Where a field name is recognised:

```php
// ShoppingListBundle/Datagrid/Extension/FrontendLineItemsGridExtension.php
$this->configManager->get('oro_shopping_list.shopping_list_limit')

// ShoppingListBundle/DependencyInjection/Configuration.php
'shopping_list_limit' => ['value' => 0, 'type' => 'integer'],
```

Click **`oro_shopping_list.shopping_list_limit`** in `->get()`: opens the field in `system_configuration.yml`.
Click **`shopping_list_limit`** in `Configuration.php`: lists the uses of the field.

- A field is followed from `oro_config_value('oro_ui.navbar_position')` in Twig; from `->get()`, `->set()` and `->reset()` in PHP;
  and from any YAML value that is a known `root.name` (service arguments, layout expressions such as
  `getValue("...")`, `config_value('...')` conditions, `toggle:` in `features.yml`).
- In `system_configuration.yml`: tree keys go to the group, list items and `api_tree` keys to the field,
  `configurator:` and `handler:` values (`'@service::method'`) to the service and to the method.
- **Uses** of a field (rule 2): the field, its line in `Configuration.php`, the tree and API tree entries, the
  features it toggles, and its uses in YAML, Twig and the project's PHP.
- A setting without a field (no entry in `system_configuration.yml`) goes to its line in `Configuration.php`.
- **Hover** on a field shows the field with its data type, the setting, and the features it toggles.

### Features

Features come from `features.yml`. Inside it, each item goes to what it names:

```yaml
# ShoppingListBundle/Resources/config/oro/features.yml
features:
    shopping_lists:
        routes:
            - oro_shopping_list_index                    # ← the route
        entities:
            - Oro\Bundle\ShoppingListBundle\Entity\ShoppingList   # ← the class (also under api_resources)
        operations:
            - oro_shoppinglist_createorder               # ← the operation in actions.yml
        configuration:
            - oro_shopping_list.backend_product_visibility   # ← the system configuration field (or group)
    saved_for_later:                                     # ← lists where the feature is used
        toggle: oro_shopping_list.saved_for_later_enabled    # ← the system configuration field
        datagrids:
            - frontend-customer-user-shopping-list-saved-for-later-grid   # ← the datagrid
```

Also followed: `dependencies` (features), `workflows`, `placeholder_items`, `dashboard_widgets` (the widget in
`dashboards.yml`) and `processes` (the process definition).

Where a feature name is recognised:

```twig
{# ShoppingListBundle/Resources/views/ShoppingList/Frontend/buttons.html.twig #}
... feature_enabled('shopping_list_create') and is_granted('oro_shopping_list_frontend_create')
```

```php
// CheckoutBundle/Api/GuestCheckoutChecker.php
return $this->featureChecker->isFeatureEnabled('guest_checkout');
```

```yaml
# ShoppingListBundle/Resources/config/controllers.yml
            - { name: oro_featuretogle.feature, feature: saved_for_later }

# ShoppingListBundle/Resources/views/layouts/default/oro_shopping_list_frontend_view/layout.yml
            optionValue: '=data["feature"].isFeatureEnabled("saved_for_later")'
```

Click the feature name in any of them: opens the feature in `features.yml` (every bundle that defines it). `calls`
such as `[addFeature, ['consents']]` work too. **Hover** shows where the feature is defined and its toggle.

### Placeholders

```yaml
# OrderBundle/Resources/config/oro/placeholders.yml
placeholders:
    placeholders:
        scripts_before:                          # ← lists the files and templates that use the placeholder
            items:
                line_item_templates: ~           # ← the item below
    items:
        line_item_templates:                     # ← lists the placeholders and features that use the item
            template: '@@OroOrder/Js/line_item_templates.js.twig'   # ← the template
        order_create_for_customer_user_link:
            applicable: '@oro_ui.placeholder.filter->isInstanceOf($entity$, Oro\Bundle\CustomerBundle\Entity\CustomerUser)'
            acl: [ oro_order_create ]            # ← the ACL resource
```

On the `applicable:` line, click **`oro_ui.placeholder.filter`** for the service, **`isInstanceOf`** for the
method in `PlaceholderFilter.php`, or the class name for the class. `action:` values go to the controller method.

```twig
{# platform/UIBundle/Resources/views/actions/view.html.twig #}
{% placeholder view_navButtons with {entity: entity} %}
```

Click **`view_navButtons`**: opens the placeholder in every `placeholders.yml` that adds items to it. The function
form `placeholder('name')` works too. **Hover** lists the items.

### Other config files

| File | What works |
| --- | --- |
| `search.yml` | The entity key goes to the class; hover adds its search alias and Find References lists every `search.yml` and `website_search.yml` that configures it. `route.name` goes to the route, `search_template` to the template. |
| `website_search.yml` | The top-level entity classes go to the class. |
| `entity.yml`, `entity_config.yml` | Class names go to the class: the keys of `entity_aliases`, `exclusions`, `virtual_fields` and `virtual_relations`, and the classes in their `query` joins. |
| `processes.yml` | A definition key lists the triggers and features that use it; a key under `triggers:` and items of `exclude_definitions` go to the definition; `entity` goes to the class. |
| `dashboards.yml` | A widget key lists the features that use it; `route` goes to the route, `acl` to the ACL resource, `twig` to the template. |
| `acl_categories.yml` | A category key lists its uses. `category:` in `acls.yml` and in `#[Acl(category: '...')]` goes to the category. |
| `permissions.yml` | Classes in `apply_to_entities` and `exclude_entities` go to the class. |
| `charts.yml`, `twig.yml` | Template names go to the template. |
| `query_designer.yml` | Entity classes, and `expr: '@Class'`, go to the class. |
| `cache_metadata.yml` | The top-level class keys go to the class. |

In every file under `Resources/config/oro/`, `'@service->method()'` and `'@service::method'` go to the service and
to the method.

### Action and condition keys

Oro resolves the `'@name'` keys of actions and conditions through tagged services. The plugin takes you from the
key to the PHP class behind it. It works in `actions.yml`, workflow files, `processes.yml` and any other YAML
config outside the layout updates.

```yaml
# ShoppingListBundle/Resources/config/oro/actions.yml
operations:
    oro_shoppinglist_createorder:
        actions:
            - '@call_service_method':            # ← Oro\Component\Action\Action\CallServiceMethod
                  service: oro_shopping_list.operation.create_order_draft_from_shopping_list   # ← the service definition
                  method: createOrderDraftFromShoppingList
            - '@redirect':                       # ← Oro\Component\Action\Action\Redirect
```

```yaml
# CheckoutBundle/Resources/config/oro/workflows/b2b_flow_checkout/transitions.yml
                        conditions:
                            '@or':               # ← Oro\Component\ConfigExpression\Condition\Orx
                                - '@empty': $checkout.customerUser
                                - '@equal': [$checkout.customerUser.isGuest, true]   # ← …\Condition\EqualTo
```

Your own actions and conditions work the same way, as soon as their service has the tag:

```yaml
# Resources/config/services.yml of your bundle
services:
    acme_demo.condition.can_send:
        class: Acme\Bundle\DemoBundle\Condition\CanSend
        tags:
            - { name: oro_action.condition, alias: acme_can_send }   # ← on the alias: lists the '@acme_can_send' keys
```

- The name is looked up among the services tagged `oro_action.action` and `oro_action.condition`. An alias with
  several names (`alias: eq|equal`) registers each of them.
- A name that is both an action and a condition (`@configurable`) opens the condition under `conditions` /
  `preconditions`, and the action under `actions` and the like.
- Inline maps work too: `conditions: { '@equal': [$a, 1] }`.
- **Hover** shows the kind (action or condition), the class, the service id, the file and line of the tag, and the
  first paragraph of the class's doc comment. On `'@or'` it reads "Implements logical OR operator."
- **Find References** on a key lists the tag and every `'@name'` key in the config files of the project and of the
  vendor bundles.
- If the class is not found through Composer autoload, the jump goes to the tag in the service file.

### Datagrid type names

Works in `Resources/config/oro/datagrids.yml` and in the layout themes' `config/datagrids.yml`.

```yaml
# ShoppingListBundle/Resources/config/oro/datagrids.yml
datagrids:
    base-shopping-list-grid:
        source:
            type:         orm                    # ← OrmDatasource
        columns:
            subtotal:
                type:          twig              # ← TwigTemplateProperty
                frontend_type: html              # not followed: handled in JavaScript
        properties:
            view_link:
                type:  url                       # ← UrlProperty
        filters:
            columns:
                id:
                    type:      number            # ← NumberFilter
        actions:
            view:
                type:          navigate          # ← NavigateAction
```

| `type` under | Tag of the service | Example |
| --- | --- | --- |
| `source` | `oro_datagrid.datasource` | `orm` → `OrmDatasource` |
| `columns.*`, `properties.*` | `oro_datagrid.extension.formatter.property` | `twig` → `TwigTemplateProperty`, `url` → `UrlProperty` |
| `filters.columns.*` | `oro_filter.extension.orm_filter.filter` | `number` → `NumberFilter`, `string` → `StringFilter` |
| `actions.*` | `oro_datagrid.extension.action.type` | `navigate` → `NavigateAction` |
| `mass_actions.*` | `oro_datagrid.extension.mass_action.type` | `delete` → `DeleteMassAction` |

- In a grid whose `source.type` is `search`, a filter type opens the search filter (tag
  `oro_search.extension.search_filter.filter`) when there is one of that name.
- The one-line form works too: `name: { type: string, data_name: p.name }`.
- **Hover** shows the kind of type, the class, the service id and where the tag is.

### Bundles

Navigation that follows how a bundle is laid out: the controller and its template, a template and its override, a
storefront action and its layout folder, an entity and the config files that name it.

| Action | Mac | Windows / Linux |
| --- | --- | --- |
| Go to Definition | ⌘-click, or F12 | Ctrl-click, or F12 |
| Find References | ⇧F12 | Shift+F12 |
| Hover | Rest the pointer, or ⌘K ⌘I | Rest the pointer, or Ctrl+K Ctrl+I |
| Search bundles and templates | ⌘; | Ctrl+; |

**Controller to template.** A template name in `#[Template]`, `render()` or `renderView()` opens the template, like
every template name:

```php
// platform/UserBundle/Controller/UserController.php
#[Template('@OroUser/User/view.html.twig')]      // ← platform/UserBundle/Resources/views/User/view.html.twig
```

Symfony's `#[Template]` always has a name in Oro 7 (the attribute's `$template` argument is required), so there is
no default template to guess. In older code, `#[Template]` or `@Template()` without a name opens the template
SensioFrameworkExtraBundle guessed from the action: `@AcmeDemo/notice/list.html.twig`, or
`@AcmeDemo/Notice/list.html.twig`, for `NoticeController::listAction`.

**Template to controller.** A template has no line that names it, so **its first line stands for the file**. Put
the cursor anywhere on line 1 that is not a name of its own (the `extends` keyword, a tag, a comment):

```twig
{# ProductBundle/Resources/views/Product/index.html.twig #}
{% extends '@OroUI/actions/index.html.twig' %}   {# ← on "extends": ⇧F12 lists ProductController.php:79 #}
```

- **Find References** (⇧F12 / Shift+F12) lists the places that use the template: `extends`, `include`, `embed`,
  `import` in Twig files, and `#[Template('...')]`, `render('...')`, `renderView('...')` in the PHP files of `src/`
  and in the controllers of every bundle. Here: `#[Template('@OroProduct/Product/index.html.twig')]` on
  `ProductController::indexAction`.
- **Hover** shows the template's name (`@OroProduct/Product/index.html.twig`), its override or what it overrides,
  and the first uses.
- **Go to Definition** opens the other file of the same name (see below); when there is none, it lists the uses.
- Clicking `'@OroUI/actions/index.html.twig'` itself still opens that template.

**Template overrides.** A file in your project's `templates/bundles/<Bundle>/` replaces the bundle's template of
the same name. OroCommerce 7.0 has no other way to override a Twig template: no bundle inherits from another, and
theme folders hold layout block themes, which have [their own lookup](docs/layouts.md).

```twig
{# templates/bundles/OroProductBundle/Product/index.html.twig (your project) #}
{% extends '@!OroProduct/Product/index.html.twig' %}   {# ← on "extends", F12: the template it replaces #}
```

- On line 1 of an override, **Go to Definition** opens the bundle's template
  (`ProductBundle/Resources/views/Product/index.html.twig`); hover says `overrides ...`.
- On line 1 of the bundle's template, **Go to Definition** opens the override, and hover says
  `overridden by templates/bundles/OroProductBundle/Product/index.html.twig (used)`.
- A name written `@!OroProduct/...` means the bundle's file only, and counts as a use of that file only.

**Widget containers.** Oro's `TemplateListener` swaps a template for its container variant when the request has
`_widgetContainer`: `@OroNote/Note/update.html.twig` becomes `@OroNote/Note/dialog/update.html.twig`.

```php
// platform/NoteBundle/Controller/NoteController.php
#[Template('@OroNote/Note/update.html.twig')]    // ← platform/NoteBundle/Resources/views/Note/dialog/update.html.twig
```

`Note/update.html.twig` does not exist, only the `dialog` one: the name opens it. On line 1 of
`Note/dialog/update.html.twig`, Find References lists `NoteController.php:113` and `:134`, the actions it is
rendered for. Hover on a template name lists its `widget/` and `dialog/` variants.

**Storefront actions and layout folders.** An action with `#[Layout]` renders the layout updates of the folder
named after its route, `layouts/<theme>/<route name>/`, in every bundle:

```php
// ShoppingListBundle/Controller/Frontend/ShoppingListController.php
#[Route(path: '/{id}', name: 'oro_shopping_list_frontend_view', ...)]
#[Layout]                                        // ← ShoppingListBundle/Resources/views/layouts/default/oro_shopping_list_frontend_view/layout.yml
```

Click **`Layout`**: lists the layout updates and block themes of every folder of that name (`layout.yml` and
`layout.html.twig` of ShoppingListBundle, and the files other bundles add for the same route), your project's
first. Hover lists the folders by theme. `#[Layout(action: 'x')]` adds the folders named after the action.

```yaml
# ShoppingListBundle/Resources/views/layouts/default/oro_shopping_list_frontend_view/layout.yml
layout:                                          # ← the route: ShoppingListController::viewAction
    imports:
```

Click **`layout`** in a file of such a folder: opens the route, `#[Route(... name: 'oro_shopping_list_frontend_view')]`
above `viewAction`. Hover shows the route's path and controller. On line 1 of a block theme in the folder
(`layout.html.twig`), hover names the route and the controller too.

**Entities in Oro config.** Hover on the name of an entity's class declaration, or on the class name in any YAML
file:

```php
// ShoppingListBundle/Entity/ShoppingList.php
class ShoppingList implements                    // ← hover: where Oro configures it; ⇧F12: all those places
```

```
Oro configuration of ShoppingList
- table oro_shopping_list, repository ShoppingListRepository at …/Entity/ShoppingList.php:44
- #[Config] at …/Entity/ShoppingList.php:47, routes oro_shopping_list_index, oro_shopping_list_view, scopes entity, ownership, dataaudit, security, email, integration
- entity.yml virtual_fields in …/ShoppingListBundle/Resources/config/oro/entity.yml:3
- datagrid base-shopping-list-grid (extended_entity_name, from) in …/ShoppingListBundle/Resources/config/oro/datagrids.yml:4
- API api_frontend.yml (entities) in …/ShoppingListBundle/Resources/config/oro/api_frontend.yml:11
- search (alias oro_shopping_list) in …/ShoppingListBundle/Resources/config/oro/search.yml:2
- ACL oro_shopping_list_frontend_view (VIEW) in …/ShoppingListBundle/Resources/config/oro/acls.yml:2
- workflow b2b_flow_checkout (init_entities) in …/CheckoutBundle/Resources/config/oro/workflows/includes/base_transitions.yml:33
- operation oro_shoppinglist_delete (entities) in …/ShoppingListBundle/Resources/config/oro/actions.yml:248
- feature shopping_lists (entities, api_resources) in …/ShoppingListBundle/Resources/config/oro/features.yml:15
```

(The hover shows whole paths; they are shortened here.) What is listed:

| Place | What counts |
| --- | --- |
| The class itself | `#[ORM\Table]`, the repository, `#[Config]` with its routes and the scopes of `defaultValues` |
| `datagrids.yml` | Every key that names the class: `from`, `join`, `extended_entity_name`, `entity_name`, ... per grid |
| `api.yml`, `api_frontend.yml`, other `api_*.yml` | `entities`, `entity_aliases`, and `target_class` in Find References |
| `search.yml`, `website_search.yml` | The entity's entry, with its alias |
| `acls.yml`, `#[Acl(class: ...)]` | Each ACL resource of the class, with its permission |
| Workflow files | `entity` and every other key of a workflow that names the class |
| `actions.yml` | `entities`, `exclude_entities` and every other key that names the class, per operation or action group |
| `processes.yml` | `entity` of a definition, triggers |
| `features.yml` | `entities`, `api_resources` |
| `entity.yml`, and every other `Resources/config/oro/*.yml` | The section that names the class (`entity_aliases`, `virtual_fields`, `exclusions`, `permissions.yml`, `cache_metadata.yml`, ...) |

- The hover shows up to five entries of each kind and says how many it left out; **Find References** (⇧F12 /
  Shift+F12) lists every place. In PHP files both are added to Intelephense's own hover and references, after
  the Symfony services of the class.
- On an entity key of `api.yml` or `search.yml`, the hover keeps its API or search details first and adds the
  rest below.
- It works for any class a config file names, not only entities: a form type named in a workflow, for example.
  `entity_config.yml` names scopes, not classes, so it has nothing to list.

**A bundle's class.** Hover on the class of a bundle, or on its name in `bundles.yml`:

```yaml
# ShoppingListBundle/Resources/config/oro/bundles.yml
bundles:
    - { name: Oro\Bundle\ShoppingListBundle\OroShoppingListBundle, priority: 60 }   # ← OroShoppingListBundle.php
```

```
Oro configuration of OroShoppingListBundle
- bundles.yml (priority 60) in …/ShoppingListBundle/Resources/config/oro/bundles.yml:2

Oro bundle OroShoppingListBundle — vendor/oro/commerce/src/Oro/Bundle/ShoppingListBundle/
- Resources/config/oro/: acl_categories, acls, actions, api_frontend, app, assets, bundles, datagrids, entity, features, jsmodules, navigation, permissions, routing, search, system_configuration
- migrations: installer Migrations/Schema/OroShoppingListBundleInstaller.php, 17 versions, latest Migrations/Schema/v1_18/
- layout themes: default
- folders: Resources/views/, Resources/public/, Resources/translations/, Controller/, Entity/
```

Click the class name in `bundles.yml` to open the bundle's class; on `class OroShoppingListBundle`, Find References
lists the `bundles.yml` line that registers it.

**Bundle files in PHP strings.**

```php
// platform/TagBundle/Api/Processor/AddTagsAssociationDescriptions.php
private const TAGS_ASSOCIATION_DOC_RESOURCE = '@OroTagBundle/Resources/doc/api/tags_association.md';
                                              // ← platform/TagBundle/Resources/doc/api/tags_association.md
```

```php
// UPSBundle/Provider/ChannelType.php
return 'bundles/oroups/img/ups-logo.gif';        // ← UPSBundle/Resources/public/img/ups-logo.gif
```

`'@XBundle/...'` opens the file of that bundle, as `$kernel->locateResource()` finds it. `'bundles/<name>/...'`
opens the bundle's `Resources/public/` file, as in YAML and Twig. Both open files, not folders:
`locateResource('@OroImapBundle/Migrations/Data/ORM/emails')` names a folder and opens nothing.

**Search.** [Go to Oro Definition](#go-to-oro-definition) has two types for this: **bundle** (every bundle; the row
opens its class and shows its folder) and **template** (every Twig template by the name Twig loads it by).

### Translations

A translation key opens the line that defines it. The plugin reads every bundle's
`Resources/translations/<domain>.<locale>.yml` and the project's `translations/` folder: 26,300 English keys and
2,200 in other locales, from 457 files, on an OroCommerce 7.0 project.

```yaml
# platform/UserBundle/Resources/config/oro/navigation.yml
navigation:
    menu_config:
        items:
            users_management:
                label:    'oro.user.menu.users_management.label'   # ← messages.en.yml, line 61

# platform/UserBundle/Resources/config/oro/datagrids.yml
            columns:
                firstName:
                    label:         oro.user.first_name.label       # ← messages.en.yml, line 114
```

```yaml
# platform/UserBundle/Resources/translations/messages.en.yml
oro:
    user:
        menu:
            users_management.label: User Management     # line 61: the cursor lands on "label"
        first_name:
            label:                          First name  # line 114
```

Click the key in the config file: the translation file opens on the key's line, with the cursor on the last part
of the key. A key translated in several locales or bundles gives a list, the `en` files first. **Hover** shows the
text of each locale with its domain, without leaving the file:

> **translation** `oro.user.menu.users_management.label`
> - `en` messages: “User Management” — `vendor/oro/platform/src/Oro/Bundle/UserBundle/Resources/translations/messages.en.yml:61`

The same works wherever a string is a known key:

```twig
{# platform/UserBundle/Resources/views/User/update.html.twig #}
            'indexLabel': 'oro.user.entity_plural_label'|trans,    {# ← messages.en.yml, line 88 #}
```

```php
// platform/UserBundle/Controller/ResetController.php
                $translator->trans('oro.user.password.force_reset.success.message', ['%email%' => $user->getEmail()])
                                                           // ← messages.en.yml, line 169
```

```js
// platform/DataGridBundle/Resources/public/js/datagrid/grid.js
                    label: __('oro.datagrid.extension.export.label'),   // ← DataGridBundle jsmessages.en.yml, line 58
```

```html
<!-- platform/DataGridBundle/Resources/public/templates/datagrid-settings/datagrid-settings-collection.html -->
            <th><span><%- _.__('oro.datagrid.settings.column.name') %></span></th>
                                                           <!-- ← DataGridBundle jsmessages.en.yml, line 115 -->
```

Where keys are recognised:

| File | Places |
| --- | --- |
| YAML and XML config | Any value: `label`, `description`, `title`, `tooltip`, `placeholder`, `entityHint`, `message` and the rest, in datagrids, actions, workflows, navigation, system configuration, API, layouts, forms and validation |
| Twig | `'key'\|trans`, with or without arguments and domain; `{% trans %}key{% endtrans %}` on one line; any other quoted string that is a key |
| PHP | `->trans('key')`, array options (`'label' => 'key'`), attribute arguments (`#[ConfigField(defaultValues: ['entity' => ['label' => 'key']])]`), constraint messages; any quoted string that is a key |
| JavaScript | `__('key')` and `_.__('key')`, the translator of `orotranslation/js/translator`. This works without typescript-language-server |
| HTML templates | Underscore templates (`Resources/public/templates/**/*.html` and others): `<%- _.__('key') %>`, `<%= __('key') %>` |

A string counts only when it is a key some translation file defines, and only when nothing else claims it: a
service id, a route, a datagrid, an operation, an ACL resource, a workflow or a config field keeps its meaning.

**Keys in the translation files.** Oro's files nest keys, write them with dots, or mix both, and all three name the
same key:

```yaml
oro:
    user:
        first_name:
            label: First name          # oro.user.first_name.label
oro.user.first_name.label: First name  # the same key
oro:
    user.first_name:
        label: First name              # the same key
```

Quoted keys and block texts (`|`, `>`) are read too. In a translation file, click a key: you get the list of its
definitions (all locales and domains) and its uses in config files, Twig templates, the project's PHP, and the
JavaScript and HTML templates of the bundles.

**Domains.** A key is looked up in the domain its place translates in. When that domain does not have the key, every
domain is used, so the click still goes somewhere.

| Place | Domain |
| --- | --- |
| Twig `\|trans` | `messages`; the domain argument when given (`\|trans({}, 'validators')`); `{% trans_default_domain 'x' %}` above it; `{% trans from 'x' %}` |
| PHP `->trans('key', [...], 'domain')` | The third argument, else `messages` |
| Constraint messages (`message:` options, constraint classes, `validation.yml`) | `validators` |
| Workflow files (`workflows.yml` and the files under `workflows/`) | `workflows` |
| Other config: datagrids, navigation, actions, system configuration, API, layouts | `messages` |
| JavaScript and HTML templates | The JavaScript domains: `oro_translation.js_translation.domains` as the bundles' `app.yml` and the project's config set it, else Oro's default, `jsmessages` and `validators` |

In OroCommerce 7.0 no bundle changes the JavaScript domains, so they are `jsmessages` and `validators`; `workflows`
is not among them unless your configuration adds it.

**Search.** [Go to Oro Definition](#go-to-oro-definition) has a **translation** type that searches keys and texts.

### Go to Oro Definition

A picker over everything the plugin indexes in the project and its vendor bundles. Each row shows the name, the
type, and the file and line. Choosing a row opens the definition.

Press **⌘;** (Command-Semicolon) on Mac or **Ctrl+;** on Windows / Linux, or run **Go to Oro Definition** from
the command palette.

It is the one shortcut for every search the plugin offers. A first list asks what to search:

| Choice | Second list |
| --- | --- |
| **All types** | every Oro definition, route, bundle and template together |
| ACL, action group, datagrid, JS module, menu, operation, route, workflow | only that type |
| **bundle** | every bundle of the project and the vendor directory; the row opens the bundle's class and shows its folder |
| **template** | every Twig template by the name Twig loads it by: `@OroUI/actions/view.html.twig` |
| **PHP class** | every class, interface, trait and enum of the project and the vendor directory |
| **translation** | every translation key with its text |
| **File (incl. vendor)** | every file of the project, vendor included |

The choice you made last comes first, so ⌘; then Enter repeats it.

The first list shows at once: the plugin reads nothing before you choose, and then only the list of that type.
Beside each type is the number of entries it had the last time its list was read (none before the first time).

Type part of a name to narrow the list: `shopping` shows the shopping list grids, operations and ACL resources
together.

**PHP class** lists what Composer's autoload reaches: the PSR-4 and PSR-0 folders and the class map, 104,000
classes on an OroCommerce 7.0 project. The row is the whole class name, so the short name
(`ShoppingListManager`) and the namespace (`Oro\Bundle\ShoppingListBundle\Manager`) both match. Choosing one
opens the file at the `class`, `interface`, `trait` or `enum` line. The list comes from file names (a `.php` file
whose name starts with a capital letter, outside `Resources` folders), so a file that declares no class can show up,
and a class added outside the editor appears after the next **Rebuild Index** or after a PHP file is saved.

**translation** searches the key and the text together: the row is the key, followed by `[en messages] User
Management`, and the file and line. Type `users_management` or `User Management`. Choosing a row opens the
translation file on that line.

**template** lists the `.twig` files of every bundle's `Resources/views/` (and `templates/`) folder as
`@OroUI/actions/view.html.twig`, and those of the project's `templates/` folder by their path. A template that
`templates/bundles/` overrides shows twice under the same name, the override first. Layout block themes
(`@OroShoppingList/layouts/default/.../layout.html.twig`) are in the list: they have such names, and Oro's own
themes use them. A template added outside the editor joins the list on the next **Rebuild Index**.

On an OroCommerce 7.0 project, **All types** holds about 8,100 rows: 3,900 Oro definitions (2,300 of them JS
modules), 1,600 routes, 320 bundles and 2,250 templates.

PHP classes and translations are not part of **All types**: there are 104,000 and 28,500 of them against 8,100
definitions, routes, bundles and templates, and they would bury the rest. Their lists are read only when you choose
the type, and read again only after they change. The language servers write them as the pick box's own rows
(`classes.items.json`, 19 MB, and `translations.items.json`, 5.9 MB, next to the index), so the plugin only reads and
parses the file: making 104,000 rows in a plugin's JavaScript took seconds. The first **PHP class** after the list
changed takes about a second (more over a slow SSH link); after that the box opens in a fraction of it. A PHP
class's file opens first, and the cursor then goes to the declaration.

JS modules are listed by every name they can be imported with: the bundle path of each
`Resources/public/js/**.js` file (`orodatagrid/js/datagrid/cell/select-row-cell`) and each exact alias of a
`jsmodules.yml` (`oro/datagrid/cell/select-row-cell`). Choosing one opens the `.js` file.

The lists come from the index the language servers build and write to the storage folder (`oro.json`,
`routes.json`, `bundles.json`, `templates.json`, `classes.json`, `translations.json`). When a list is missing, because the project was never opened
with the plugin or no file is open yet, the command builds the index first and shows **Indexing the project…** in
the status bar; on a large project that takes about four seconds. See [Rebuild Index](#rebuild-index).

Each search writes its timings to the plugin log (**Plugins → Show Plugin Log**), so a slow step can be named:

```
index: classes.items.json (19030161 characters): read 610 ms, parse 190 ms, items 0 ms; 800 ms
Go to Class: 104492 classes; list 812 ms, hand-off 240 ms; 1052 ms
Go to Oro Definition: 28504 translations; list 1 ms, hand-off 60 ms; 61 ms
Open File: 131997 files; list 0 ms, items 3 ms, hand-off 180 ms; 183 ms
```

`read` is the file coming from the folder's machine, `parse` and `items` turn it into rows (0 ms when the servers
wrote the rows), `list` is all of that together (near 0 when nothing changed since the last search), and `hand-off`
is the plugin giving the rows to Mayoi's pick box. The time Mayoi then needs to show the box is not in the log.

## JavaScript

The plugin brings the language server for JavaScript files (`.js`, `.mjs`, `.cjs`). It does two things.

**Module names open the module.** Go to Definition (⌘-click or F12 on Mac, Ctrl-click or F12 on Windows / Linux) on
a module name opens the file that Oro's webpack build would load, and hover (rest the pointer, or ⌘K ⌘I /
Ctrl+K Ctrl+I) shows its path. This needs only Node.js. A module name is the string of:

- ES modules: `import x from 'name'`, `import 'name'`, `export ... from 'name'`, `import('name')`;
- AMD and CommonJS: `require('name')`, and the dependency list of `define([...])` and `require([...])`.

Names are resolved as Oro does it:

| Name | Opens |
| --- | --- |
| `oroui/js/mediator` | `Resources/public/js/mediator.js` of OroUIBundle (the bundle's own file, also before `assets:install`) |
| `oro/datagrid/action/dialog-action` | The target of the alias in a `jsmodules.yml`, also of a layout theme's `config/jsmodules.yml` |
| `tpl-loader!oroshoppinglist/templates/...html`, `text!...` | The file after the loader prefix |
| `jquery`, `underscore`, `backbone` | The alias target, else the package's entry file in `node_modules` |
| `./locale-settings`, `../views/x` | The file next to the current one |

```js
// ShoppingListBundle/Resources/public/js/datagrid/action/update-configurable-product-action.js
import mediator from 'oroui/js/mediator';                  // ← platform/UIBundle/Resources/public/js/mediator.js
import routing from 'routing';                             // ← vendor/friendsofsymfony/jsrouting-bundle/Resources/public/js/router.js
import DialogAction from 'oro/datagrid/action/dialog-action';
                                                           // ← an alias: platform/DataGridBundle/Resources/public/js/datagrid/action/dialog-action.js
import actionsTemplate from 'tpl-loader!oroshoppinglist/templates/datagrid/action/dialog-actions.html';
                                                           // ← ShoppingListBundle/Resources/public/templates/datagrid/action/dialog-actions.html

    getLink: function() {
        return routing.generate('oro_shopping_list_frontend_matrix_grid_update', {
                                                           // ← the route: MatrixGridOrderController::updateAction
```

```js
// platform/UIBundle/Resources/public/js/extend/backbone.js
define(function(require) {
    const tools = require('oroui/js/tools').default;      // ← platform/UIBundle/Resources/public/js/tools.js
```

```js
// platform/UIBundle/Resources/public/lib/chaplin.js
define(['backbone', 'underscore', 'oroui/js/app/services/load-modules'], function(Backbone, _, loadModules) {
                                                           // ← each name opens its file: node_modules/backbone/backbone.js, ...
```

The route name in `routing.generate('...')` opens the route, and hover shows its path and controller, as in PHP and
Twig. A translation key in `__('...')` or `_.__('...')` opens the translation: see [Translations](#translations).
Other strings in JavaScript files are not followed.

**Imported names open the module too.** typescript-language-server does not know Oro's module names, so on its own
it stops at the `import` line. The plugin follows the import:

```js
// platform/FormBundle/Resources/public/js/validator/number.js
import localeSettings from 'orolocale/js/locale-settings';

        const numberFormats = localeSettings.getNumberFormats('decimal');
        //                    ↑ localeSettings   → platform/LocaleBundle/Resources/public/js/locale-settings.js, line 13
        //                                   ↑ getNumberFormats → the same file, line 293
```

```js
// platform/LocaleBundle/Resources/public/js/locale-settings.js
const localeSettings = {                  // line 13: where "export default localeSettings;" (line 436) leads
    getNumberFormats: function(style) {   // line 293
```

- An imported name (`import X from`, `import {X} from`, `const X = require(...)`, an AMD `define([...],
  function(X)`) opens the module's file at the declaration behind the export. `export default X;` is followed to
  where `X` is declared; a named import opens the `export` of that name.
- A member of an imported name opens the line that defines it in that module: a property or a method of the
  exported object or class, also inside `BaseView.extend({...})`, or `X.prototype.name =`. This is one level deep:
  in `a.b.c`, `b` is found and `c` is not, and inherited members are not looked up in the parent module.
- Hover adds the module, the file and line, and the target line.
- typescript-language-server's own answer is kept whenever it leaves the file. The plugin steps in when the answer
  is empty or stops at the import line.

**HTML templates.** The plugin also serves `.html` files, for the underscore templates under
`Resources/public/templates/`: a translation key in `<%- _.__('key') %>` or `<%= __('key') %>` opens the translation
and hover shows its text. Nothing else in HTML files is answered. No other plugin's HTML language server can run
alongside it (Mayoi runs one server per language; Mayoi has none built in).

**Everything else comes from typescript-language-server**, which must be installed on the machine that holds the
files (see [Prerequisites](#prerequisites)): Go to Definition on variables, functions and members, hover, Find References (⇧F12 / Shift+F12), problems
and symbols. The plugin starts it and passes its answers through. Install it with:

```sh
npm install -g typescript-language-server typescript@5
```

then restart the server from **Plugins → Show Language Servers**. Without it, module names, imported names,
translation keys and `routing.generate()` still work and nothing else does; **Plugins → Show Plugin Log** has a
line that says so.

Mayoi's built-in **TypeScript** plugin also serves JavaScript, and Mayoi runs one server per language. The built-in
plugin is off by default: leave it off. When it is on, Mayoi uses it for JavaScript files (built-in plugins come
first) and the module names above do not open.

## Rebuild Index

**Rebuild Index** (**⇧⌘;** on Mac, **Ctrl+Shift+;** on Windows / Linux, or the command palette) makes the plugin read
the project again now: bundles, config files, routes, Oro definitions, translations and PHP classes, and the file
list of **File (incl. vendor)**. Use it after `composer install`, after switching branches, or when something new is
not found. Day to day you do not need it: the servers notice changed and new files in the folders they know within
a few seconds.

The status bar shows what it is doing (**Waiting for the language servers…**, then **Indexing the project…**, and
**Listing the folder's files…**), and a notification says how it ended:

- **Index rebuilt.** On an OroCommerce 7.0 project that takes about five seconds.
- **Rebuild Index failed:** with the reason, when the build failed or did not finish within 120 seconds.
- **Lost the connection to** the host, when an SSH folder's machine stopped answering. Reconnect and run it again.

Running the command while a build is under way, from this command or from a search that found no index, joins that
build instead of starting another.

How it works: a plugin command cannot send a language server a message, so the command writes a token to the
`reindex` file of the storage folder (`.mayoi/tabhan-oro/`). Every running server of the plugin watches that file,
answers in `reindex.ack`, builds its index from nothing, writes the lists again and puts the token in `reindex.done`,
followed by `fail` and the reason when the build failed. In SSH folders the servers run on the host and the command writes the file there, so it works the
same.

Mayoi starts a language server only when a file of its language opens, and a plugin cannot start one. So when no
PHP, YAML, XML, Twig, JavaScript or HTML file was opened in the folder since Mayoi started, there is no server to
wait for, and the command builds the index itself at once: it runs the servers' script once on the folder's
machine, which writes the same lists and ends. It does the same when a server should be running but does not answer
within 10 seconds. **Go to Oro Definition** builds the index this way when a list it needs is missing, so it works
in a folder where you have not opened a file yet.

Intelephense keeps its own index of PHP code, which this command does not rebuild: see
[How indexing works](#how-indexing-works).

## Open files in vendor

Mayoi's Quick Open (⌘P, Ctrl+P) lists only the files Git tracks, so it never shows the Composer vendor directory.
**Go to Oro Definition** (⌘; / Ctrl+;) then **File (incl. vendor)** fuzzy-finds any file: what Git lists (tracked
and untracked, not ignored) plus every file of the vendor directory.

- Ignored folders stay out because Git ignores them. `var/`, `public/media/` and `public/bundles/` are left out
  even when Git tracks a file in them, and in folders that are not Git repositories. The `openFileExcludes`
  setting changes that list; it takes globs relative to the folder, such as `["vendor/**/docs", "public/build"]`.
- The list is made on the folder's machine (the SSH host for a remote folder) a few seconds after a folder with a
  `composer.json` opens, so the first search has it. Once it is a minute old, the next search lists Git's files
  again in the background. The vendor directory's files, most of the list, are listed again only when Composer
  installed or updated (`composer.lock` or `vendor/composer/installed.json` changed), and on **Rebuild Index**.
- Search ranks as Quick Open does: the file name first, so `Order.php` puts a file of exactly that name on top,
  and a folder narrows it, as `Entity/Order`. With nothing typed, the files you opened recently come first.

The file search has no command or shortcut of its own: it is a choice of **Go to Oro Definition**. Once you chose
it, ⌘; then Enter opens it again.

## Limitations

**General**

- Only the places listed in this guide are followed. A string that is also a service id, a parameter or a route
  keeps that meaning. In Twig and PHP strings a datagrid wins over an operation of the same name, and a workflow
  name, a JS module or a bundle path counts only when nothing else claims the string.
- Uses in PHP are read from the project's `src/` and from the `Controller/` folders of every bundle, not from the
  other PHP files of vendor bundles. Uses in YAML and Twig cover vendor bundles too.
- The first line of a Twig file stands for the file only where the cursor is on nothing else: on a template name,
  a function or a translation key of that line, that name keeps its meaning.
- Uses are searched when you first ask for them: the first "list uses" reads the files once (about half a second
  for a system configuration field on a large project); later requests are immediate.
- No completion (see [PHP](#php)). Diagnostics come from Intelephense only; the plugin reports no problems in YAML
  or Twig.
- The plugin's `yaml` and `xml` language servers take every YAML and XML file of the folder. Another plugin that
  brings a YAML or XML language server cannot run alongside them.
- **Go to Oro Definition** and **Rebuild Index** in SSH folders need a `storagePath` relative to the project (the
  default is).
- The plugin's `html` language server takes every HTML file of the folder, for the translation keys of underscore
  templates. Another plugin that brings an HTML language server cannot run alongside it.

**Symfony**

- Services that bundles create in PHP code (extensions and compiler passes), such as
  `doctrine.orm.entity_manager`, are not known. Neither are services from attributes (`#[AsAlias]`,
  `#[Autoconfigure]`) or `_instanceof`.
- `when@env` blocks and every `config_*.yml` are all indexed: a service defined for several environments lists
  every definition.
- Routes added by loaders that run code (custom loader types other than `oro_auto` and `oro_expose`, routes built
  in PHP) are not known.
- Twig: blocks, macros, variables, and functions Twig defines in its parser (`block`, `parent`) are not followed.

**Oro config**

- Operations: `replace:` lists option names, so it is not followed. All-caps names (`DELETE`) are not followed in
  Twig and PHP strings.
- Workflows: `$.data` and `$attribute` paths, `workflows.php`, the translation keys Oro generates from workflow
  names (`oro.workflow.<name>.step.<step>.label`; written keys are followed), `form_options.attribute_fields` and
  the `section.name` paths in an import's `replace` are not followed.
- Menus: PHP menu builders and providers, `uri` and `scope_type` are not covered.
- Translations: only YAML translation files are read (no XLIFF, no translations stored in the database). Keys built
  in code (`'oro.user.' ~ name ~ '.label'`) and keys Oro derives from entity and field names are not followed. A
  `{% trans %}` block must sit on one line. The domain is taken from the place as the
  [table](#translations) says, not from the code that finally translates the string. In JavaScript only
  `__('key')` and `_.__('key')` are read. Uses in PHP are searched in the project's `src/` only.
- System configuration: in PHP, a field name held in a constant (`->get(self::KEY)`,
  `Configuration::getConfigKeyByName('x')`) is not followed. Settings are read from
  `SettingsBuilder::append($node, [...])` with a literal array only.
- Features: `commands`, `cron_jobs`, `mq_topics`, `navigation_items` and `sidebar_widgets` are not followed.
- Tagged names: tags written in XML service files or as PHP attributes are not read. Message queue topic names and
  `frontend_type` values are not followed. `sanitize.yml` names database tables, so nothing opens there.

**API, layouts and assets:** see the end of [docs/api.md](docs/api.md#limitations) and
[docs/layouts.md](docs/layouts.md#limitations).

**JavaScript**

- typescript-language-server does not know Oro's module names, so it reports no types across such imports. The
  plugin follows an imported name and its direct members into the module (see [JavaScript](#javascript)); deeper
  chains (`a.b.c`), members inherited from a parent module, and names re-exported through another module are not
  followed.
- A module replaced through the `map` section of a `jsmodules.yml` opens the original module, not the replacement.
- Module names in template literals, and in calls other than the ones listed (`loadModules('name')`), are not
  followed. Module names in Twig (`data-page-component-module`) are covered by
  [JS modules](docs/layouts.md#js-modules-and-assets).
- TypeScript files (`.ts`, `.tsx`) and `.jsx` files are not served by this plugin.
- The first click on a module name after the server starts waits for the index (about two seconds on a large
  project).

**Editor (Mayoi)**

- Diagnostics show as underlines, the status-bar count and **Show Problems** only.
- There is no progress display for language servers; see [How indexing works](#how-indexing-works).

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
| `javascriptPath` | `typescript-language-server` | The typescript-language-server program for JavaScript files, by name or path. When it is not found, only module names and `routing.generate()` work |
| `javascriptArgs` | `["--stdio"]` | Its arguments |
| `tsserverPath` | empty | The `tsserver.js` of a TypeScript 5 or 6, when the project has none in `node_modules` and none is installed next to typescript-language-server |
| `openFileExcludes` | `["var", "public/media", "public/bundles"]` | Globs left out of the **File (incl. vendor)** search |

The Composer vendor directory is always indexed, even when Git ignores it. It is read from `COMPOSER_VENDOR_DIR`,
then from `config.vendor-dir` in `composer.json` (or in the file `COMPOSER` points to), and otherwise defaults to
`vendor`. Intelephense's default excludes stay in place, including `**/vendor/**/{Tests,tests}/**`.

The excludes are worked out when the server starts. After you change `.gitignore` or the exclude settings, restart
the server from **Plugins → Show Language Servers**.

### PHP file icon

Mayoi's built-in file icons have none for PHP. The plugin brings a file icon theme, **Mayoi + PHP**, that gives
`.php` files a purple code icon and leaves every other file and folder with Mayoi's own icons. Choose it under
**View → Theme → File Icon Theme**. It needs a Mayoi release after 0.23.6. Only one icon theme is active at a
time, so with another theme (such as Material Icon Theme) you get that theme's PHP icon instead.

## How indexing works

There are two indexes.

**The plugin's index** (Symfony and Oro navigation) is read statically from the files:

- Classes are found through Composer's generated `vendor/composer/autoload_psr4.php` and `autoload_classmap.php`,
  and the project's `composer.json` `autoload`.
- Bundles are the `*Bundle.php` files under `src/` and the vendor directory, and those in `config/bundles.php`.
- Config files are those under each bundle's `Resources/config/` and `config/` folders and the project's
  `config/` (and `app/config/`). Controllers are the PHP files that routing imports load.
- Layout files are read when you first use a layout lookup, so the first one takes a little longer.

It is built when a server starts and follows changes: open documents as you type, other files when they change
on disk (a save in the editor reaches every server at once; a change made outside the editor is seen with the next
request, and used from the one after it).

- The first start in a project reads every config file: about 2.5 s on a large OroCommerce project (5,300 config
  files). The servers keep what each file held in `index-<hash>.json` in the storage folder (15 MB there), so a
  later start reads only the files that changed and is ready in under a second. Servers that start together share
  the first build: one reads the files, the others wait for its `index-<hash>.json`.
- No request waits for the index. Until it is there, the Symfony and Oro answers are missing (a server of the
  plugin waits up to 1.2 s for it before it answers with nothing), and PHP and JavaScript answers come from
  Intelephense and typescript-language-server alone. The same holds during **Rebuild Index**: the servers answer
  from the index they have until the new one is complete.
- The places that use a name (**Find References** on a template, route, translation key, datagrid, ACL resource,
  configuration field …) come from one scan of the templates, the PHP and JavaScript files and the config files
  (13,000 files, 1.4 s there). It starts a second after the index is ready, is kept per file, and reads again only
  the files that changed.
- One server of a folder writes the files of the **Go to** commands (`routes.json`, `oro.json`, `classes.json` …);
  the file `writer` in the storage folder names it.
- When Intelephense or typescript-language-server ends, the plugin starts it again once and says so in the plugin
  log. When it ends again, the Symfony and Oro answers remain; restart the server from **Plugins → Show Language
  Servers** to get the PHP or JavaScript features back.
- Each server of the plugin takes 160 to 190 MB of memory on that project, the one that writes the files about
  300 MB.

**Intelephense's index** (PHP language features) is built the first time you open a project: Intelephense parses
every PHP file that is not excluded and writes a cache to `.mayoi/tabhan-oro/` in the project. Until that
finishes, PHP features that work within the current file are available, but cross-file features are incomplete.
Later starts read the cache and only parse the files that changed.

- To see when it has finished, open **Plugins → Show Plugin Log** and look for
  `Indexer: Indexing finished. N of N files indexed in X s.`
- Measured on a large real-world project (about 1 GB `vendor/`, Linux): the first index took about 1 min 45 s,
  with a peak of about 3 GB of memory for the Intelephense process and a 160 MB cache. Later starts are ready in
  about 10 s.
- To force a full reindex, delete `.mayoi/tabhan-oro` in the project (on the SSH host for a remote folder), then
  restart the server from **Plugins → Show Language Servers**.

## Development

```sh
npm test                 # manifest, resolver, Symfony and Oro servers, Intelephense smoke tests (needs intelephense)
node scripts/build.mjs   # rebuild plugin.json after editing anything under src/
mayoi plugin dev         # load the plugin from this folder; it reloads on save
```

In a local folder Mayoi runs each server's resolver as `node src/local/<mode>.cjs` (`localResolve`; no shell is
needed, so this works on Windows); for an SSH folder it runs as `node -e` through `resolve` and a small `sh`
launcher that finds node. The commands that run scripts use `sh` and fall back to `node` where there is none.
Windows is untested by the author.
The resolver is tabhan-php's `src/resolve.js`, the bundled `src/server/` (compressed) and `src/symfony.js`. It
writes the server script to the storage folder and starts it: `php` as a proxy in front of Intelephense, `yaml`,
`xml` and `twig` as their own servers.

The Oro behaviour lives in `src/server/platform.js`, the extension point tabhan-symfony keeps for forks, and the
modules it combines (`datagrids.js`, `actions.js`, `acls.js`, `workflows.js`, `navigation.js`, `api.js`,
`layouts.js`, `assets.js`, `sysconfig.js`, `features.js`, `oroconfigs.js`, `tags.js`, `symbols.js`). Changes of
tabhan-symfony are merged from its repository: `git fetch upstream && git merge upstream/develop`, then
`node scripts/build.mjs`. Plugin errors are under **Plugins → Show Plugin Log**.
