# Storefront layouts and frontend assets

Navigation for OroCommerce layout updates, themes, Twig block themes, `jsmodules.yml`, `assets.yml` and bundle
asset paths.

Shortcuts used below:

- **Go to definition**: ⌘-click (Mac) / Ctrl-click (Windows/Linux), or F12 with the cursor on the name.
- **Hover**: rest the mouse pointer on the name.

In the snippets, `[[...]]` marks the part you click.

## Layout update files

Files under `Resources/views/layouts/<theme>/` (and `templates/layouts/<theme>/`), except `theme.yml` and the
`config/` folder.

### Imports

```yaml
layout:
    imports:
        -
            id: [[oro_product_list]]
            root: __root
```

Opens the first layout file of every `layouts/<theme>/imports/oro_product_list/` folder, in the file's theme and
its parent themes (all bundles). The short form `- oro_product_list` works too. Hover lists the folders and
their layout files.

### Block types

```yaml
        - '@add':
            id: offer_badge
            blockType: [[container]]
```

Opens the PHP class of the service tagged `layout.block_type` with that alias (here `ContainerType`). A block
type without a class of its own (a configurable type declared with `setOptionsConfig`) opens its service
definition. Hover shows the service id and the class.

### Block themes

```yaml
        - '@setBlockTheme':
            themes: '[[portfolio_notice.html.twig]]'
        - '@setFormTheme':
            themes:
                - '[[../form_theme.html.twig]]'
                - '[[@OroProduct/layouts/default/page/layout.html.twig]]'
```

Opens the template. A plain or relative path is resolved against the folder of the layout file, as Oro does;
`@Bundle/...` names are resolved as Twig names.

### Block ids

```yaml
        - '@add':
            id: shop_note
            parentId: [[page_content]]
            siblingId: [[title]]
        - '@remove': { id: [[copyright]] }
        - '@addTree':
            items:
                banner:
                    blockType: container
            tree:
                [[page_content]]:
                    [[banner]]: ~
```

A block id in `parentId`, `siblingId`, the `id` of any action other than `@add`, the keys under `tree:` and the
`root:` of an import goes to where the block is added (`@add`, or the `items:` of `@addTree`) in the same theme
or one of its parent themes.

- Hover on a block id shows where it is added and with which block type.
- On the id of an `@add` (or an `items:` key), go to definition lists every place that uses the block. **Find
  references** gives the same list from any use.
- Blocks of imports: inside an import folder `__name` goes to the block of that import and `__root` goes to the
  import statements that set its root. Outside, an import with `namespace: top` makes `__title` reachable as
  `top_title`; an import without a namespace makes it `title`.

## Themes

```yaml
# Resources/views/layouts/optimized/theme.yml
parent: [[default]]
```

Opens every `theme.yml` of the theme `default` (several bundles can contribute one). Hover lists those files
and the theme's own parent chain.

## Twig block themes

In templates under `layouts/<theme>/`:

```twig
{% block [[_copyright_widget]] %}
{% block [[__oro_product_grid__plp_type_chip_widget]] %}
{% block [[container_widget]] %}
```

- `_<block id>_widget` goes to where the block is added.
- `__<import>__<name>_widget` goes to the block `__<name>` of that import.
- `<block type>_widget` goes to the block type.

## jsmodules.yml

`Resources/config/oro/jsmodules.yml` and a theme's `config/jsmodules.yml`:

```yaml
aliases:
    [[base64$]]: [[oroui/js/extend/base64]]
app-modules:
    - [[oroui/js/app/modules/layout-module]]
map:
    '*':
        [[orofilter/js/filters-manager]]: [[acmefilter/js/filters-manager]]
dynamic-imports:
    commons:
        - [[acmeproduct/js/app/views/product-options-button-view]]
```

Every module name (in `aliases`, `app-modules`, `configs`, `map`, `shim`, `dynamic-imports`) opens its JS file:

- `oroui/js/foo` is `Resources/public/js/foo.js` of the bundle whose name, lower-cased and without `Bundle`, is
  `oroui` (`OroUIBundle`); the installed copy in `public/bundles/` is the fallback.
- an alias name opens the file its alias points to; prefix aliases (without `$`) apply too.
- other names are looked up in `node_modules/`.

The same module names are recognised in Twig and in other YAML files:

```twig
<div data-page-component-module="[[oroui/js/app/components/view-component]]"
     data-page-component-options="{{ {view: '[[acmeproduct/js/app/views/badge-view]]'}|json_encode }}">
```

## assets.yml and bundle paths

```yaml
# Resources/config/oro/assets.yml or layouts/<theme>/config/assets.yml
styles:
    inputs:
        - '[[bundles/orofrontend/default/scss/settings/global-settings.scss]]'
```

`bundles/<name>/...` opens `Resources/public/...` of the bundle (`bundles/orofrontend/` is `OroFrontendBundle`).
For SCSS, a partial (`_name.scss`) is found too. This works for the same paths anywhere in YAML and Twig:

```twig
<img src="{{ asset('[[bundles/acmeui/default/images/logo.png]]') }}">
```

```yaml
logo: [[bundles/orofrontend/default/images/logo/demob2b-logo.svg]]
template: '[[@AcmeThemeBundle/Resources/views/Form/fields.html.twig]]'
```

`@XBundle/...` opens the file at that path inside the bundle.

## Limits

- A string that is also a service id, parameter, route, datagrid, operation, ACL resource or workflow name keeps
  that meaning; module names and bundle paths are only offered when the file exists.
- Block ids are matched by name within the theme and its parents; conditions of layout updates and the page
  they apply to are not evaluated, so a block added in several layout files lists them all.
- Block ids built at run time, block types registered in XML or PHP, and layout updates written in PHP are not
  found.
- Glob inputs (`bundles/oro*/**`) and paths without a file extension (font paths, folders) do not open
  anything.
- Layout files are read when you first use one of these lookups, so the first one takes a little longer.
- There is no navigation from JS files; module names are resolved from YAML and Twig only.
