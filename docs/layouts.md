# Storefront layouts and frontend assets

Part of the [tabhan-oro guide](../README.md).

| Action | Mac | Windows / Linux |
| --- | --- | --- |
| **Go to Definition** | ⌘-click the name, or F12 | Ctrl-click the name, or F12 |
| **Hover** | Rest the pointer on the name, or ⌘K ⌘I | Rest the pointer on the name, or Ctrl+K Ctrl+I |
| **Find References** | ⇧F12 | Shift+F12 |
| **Go Back** | ⌃- | Alt+Left |

The examples are real files of OroCommerce 7.0; open them with **Go to Oro Definition** (⌘; on Mac,
Ctrl+; on Windows / Linux), then **File (incl. vendor)**. Paths starting with `ShoppingListBundle/` are under
`vendor/oro/commerce/src/Oro/Bundle/`. In the snippets, `# ← ` marks the name to click and says where it goes;
lines not needed for the example are left out.

## Layout updates, themes and block themes

Works in layout update files under `Resources/views/layouts/<theme>/` (and `templates/layouts/<theme>/`), in
`theme.yml` and in the Twig block themes next to them.

```yaml
# ShoppingListBundle/Resources/views/layouts/default/oro_shopping_list_frontend_view/layout.yml
layout:
    imports:
        -
            id: customer_user_shopping_list      # ← layouts/default/imports/customer_user_shopping_list/layout.yml
            root: page_content                   # ← where the block is added (UIBundle page/layout.yml)
    actions:
        - '@setBlockTheme':
            themes: 'layout.html.twig'           # ← the template next to this file
        - '@setOption':
            id: datagrid                         # ← where the block is added (the datagrid import)
        - '@move':
            id: page_content
            parentId: page_main_content          # ← where the block is added
            siblingId: page_sidebar              # ← where the block is added
        - '@add':
            id: no_shopping_lists                # ← lists every place that adds or uses the block
            parentId: page_content
            blockType: block                     # ← the block type class: BaseType.php
```

```twig
{# ShoppingListBundle/Resources/views/layouts/default/oro_shopping_list_frontend_view/layout.html.twig #}
{% block _no_shopping_lists_widget %}
{% block __customer_user_shopping_list__checkout_errors_modal_button_widget %}
```

Click **`_no_shopping_lists_widget`**: goes to the `@add` of `no_shopping_lists` above. Click the second name: goes
to the block `__checkout_errors_modal_button` in the import `customer_user_shopping_list`.

```yaml
# vendor/oro/commerce/src/Oro/Bundle/CMSBundle/Resources/views/layouts/optimized/theme.yml
parent: default                                  # ← every theme.yml of the theme "default" (several bundles)
```

- **Imports.** `id:` (or the short form `- name`) opens the first layout file of every
  `layouts/<theme>/imports/<name>/` folder, in the file's theme and its parent themes. Hover lists the folders.
- **Block ids.** `parentId`, `siblingId`, the `id` of any action other than `@add`, the keys under `tree:` and the
  `root:` of an import go to where the block is added (`@add`, or the `items:` of `@addTree`), in the same theme or
  a parent theme. Hover shows where it is added and with which block type.
- **Blocks of imports.** Inside an import folder, `__name` goes to the block of that import and `__root` to the
  import statements that set its root. Outside, an import with `namespace: top` makes `__title` reachable as
  `top_title`; an import without a namespace makes it `title`.
- **Block types.** `blockType:` opens the PHP class of the service tagged `layout.block_type` with that alias. A
  configurable type without a class of its own (`shopping_list_awere_block`, declared with `setOptionsConfig`)
  opens its service definition.
- **Block themes.** `themes:` of `@setBlockTheme` and `@setFormTheme` opens the template: a plain or relative path
  is resolved against the folder of the layout file, `@Bundle/...` as a Twig name.
- **Twig block names.** `_<block id>_widget` goes to where the block is added; `__<import>__<name>_widget` to the
  block `__<name>` of that import; `<block type>_widget` to the block type.
- **Themes.** `parent:` in `theme.yml` opens every `theme.yml` of that theme. Hover lists them and the theme's own
  parent chain.

## JS modules and assets

```yaml
# ShoppingListBundle/Resources/config/oro/jsmodules.yml
app-modules:
    - oroshoppinglist/js/app/modules/validator-constraints-module   # ← Resources/public/js/app/modules/…-module.js
```

```yaml
# ShoppingListBundle/Resources/views/layouts/default/config/jsmodules.yml
aliases:
    oro/datagrid/action/add-notes-action$: oroshoppinglist/js/datagrid/action/add-notes-action   # ← both sides open the JS file
```

```yaml
# ShoppingListBundle/Resources/views/layouts/default/config/assets.yml
styles:
    inputs:
        - 'bundles/oroshoppinglist/default/scss/settings/global-settings.scss'   # ← Resources/public/default/scss/settings/…
```

```twig
{# ShoppingListBundle/Resources/views/LineItem/widget/update.html.twig #}
data-page-component-module="orofrontend/js/app/components/widget-form-component"
```

Click **`orofrontend/js/app/components/widget-form-component`**: opens
`vendor/oro/customer-portal/src/Oro/Bundle/FrontendBundle/Resources/public/js/app/components/widget-form-component.js`.

- **Module names** in `jsmodules.yml` (`aliases`, `app-modules`, `configs`, `map`, `shim`, `dynamic-imports`), in
  Twig and in other YAML files: `oroui/js/foo` is `Resources/public/js/foo.js` of the bundle whose name,
  lower-cased and without `Bundle`, is `oroui` (`OroUIBundle`). The installed copy in `public/bundles/` is the
  fallback. An alias name opens the file its alias points to. Other names are looked up in `node_modules/`.
- **Bundle paths** anywhere in YAML and Twig: `bundles/<name>/...` opens `Resources/public/...` of the bundle
  (`asset('bundles/acmeui/default/images/logo.png')`, `icon: bundles/orocalendar/img/my_calendar.png`). For SCSS,
  a partial (`_name.scss`) is found too. `@XBundle/...` opens the file at that path inside the bundle.
- Module names and bundle paths are only offered when the file exists.

## Limitations

- Block ids are matched by name within the theme and its parents. Conditions of layout updates and the page they
  apply to are not evaluated, so a block added in several layout files lists them all.
- Block ids built at run time, block types registered in XML or PHP, and layout updates written in PHP are not
  found. The `'@add'`, `'@setOption'` and other `@` keys of layout updates are layout actions, not tagged services.
- Glob inputs (`bundles/oro*/**`) and paths without a file extension (font paths, folders) open nothing.
- There is no navigation from JS files; module names are resolved from YAML and Twig only.
- A string that is also a service id, parameter, route, datagrid, operation, ACL resource or workflow name keeps
  that meaning.
- Layout files are read when you first use one of these lookups, so the first one takes a little longer.
