# Oro config entries

Navigation for the named entries of Oro's config files (`Resources/config/oro/*.yml`) and the places that use
them in Twig, PHP and YAML.

- **Go to definition**: ⌘-click (Mac) / Ctrl-click (Windows/Linux), or F12.
- On the key that defines an entry, the same shortcut lists **where the entry is used**.
- **Hover** shows where an entry is defined and a few facts about it.

In the snippets below, `[[...]]` marks the part you click.

## System configuration

Fields and groups come from `system_configuration.yml`. A field `oro_locale.country` is also setting `country`
of root `oro_locale` in the bundle's `DependencyInjection/Configuration.php` (`SettingsBuilder::append`).

Twig:

```twig
{% set bg_color = oro_config_value('[[aaxis_ui.main_menu_background_colors]]') %}
```

→ the field in `Aaxis/Bundle/UIBundle/Resources/config/oro/system_configuration.yml`.

PHP (`->get()`, `->set()` and `->reset()` with a known field):

```php
return (bool) $this->configManager->get('[[oro_lab_publish.page_publication_enabled]]');
```

YAML (any `root.name` that is a known field: service arguments, layout expressions, conditions):

```yaml
arguments:
    - '[[oro_product.product_image_placeholder]]'
```

```yaml
visible: '=data["system_config_provider"].getValue("[[buckman_cookie_consent.cookieyes_site_id]]")'
```

Inside `system_configuration.yml`:

```yaml
system_configuration:
    groups:
        [[locale_settings]]:              # lists where the group is used
            title: oro.locale.system_configuration.groups.locale_settings.title
            configurator: '@[[oro_locale.configurator.localization_configurator]]::[[buildForm]]'   # the service, the method
    fields:
        [[oro_locale.country]]:           # lists where the field is used
            data_type: string
    tree:
        system_configuration:
            platform:
                children:
                    [[general_setup]]:               # → the group
                        children:
                            [[locale_settings]]:     # → the group
                                children:
                                    - [[oro_locale.country]]   # → the field
    api_tree:
        localization:
            [[oro_locale.country]]: ~     # → the field
```

The list of a field's uses holds the field, its line in `Configuration.php`, the tree and API tree entries, the
features it toggles, and its uses in YAML, Twig and the project's PHP.

In `Configuration.php`, the key of a setting lists the same places:

```php
SettingsBuilder::append($rootNode, [
    '[[country]]' => ['value' => null],
    self::[[ENABLED_LOCALIZATIONS]] => ['value' => [], 'type' => 'array'],
]);
```

A setting without a field (no entry in `system_configuration.yml`) goes to its line in `Configuration.php`.

Hover on a field name shows the field, its data type, the setting, and the features it toggles.

## Features

Features come from `features.yml`.

```twig
{% if feature_enabled('[[email]]') %}
```

```php
return $this->featureChecker->isFeatureEnabled('[[page_publication]]');
```

```yaml
tags:
    - { name: oro_featuretogle.feature, feature: [[rfp]] }
calls:
    - [addFeature, ['[[consents]]']]
```

```yaml
visible: '=data["feature"].isFeatureEnabled("[[rfp_frontend]]")'
```

→ the feature in `features.yml` (every bundle that defines it).

Inside `features.yml`, each item goes to what it names:

```yaml
features:
    [[page_publication]]:                     # lists where the feature is used
        toggle: [[oro_lab_publish.page_publication_enabled]]   # → the system configuration field
        dependencies:
            - [[user_impersonation]]          # → the feature
        routes:
            - [[oro_product_frontend_quick_add]]   # → the route
        operations:
            - [[oro_impersonate_preview_page_user_login]]   # → the operation in actions.yml
        workflows:
            - [[b2b_flow_checkout]]           # → the workflow
        datagrids:
            - [[products-grid]]               # → the datagrid
        entities:
            - [[Oro\Bundle\RFPBundle\Entity\Request]]   # → the class (also api_resources)
        configuration:
            - [[guest_quick_order_form]]      # → the system configuration group
            - [[oro_product.product_prices_export_enabled]]   # → the field
        placeholder_items:
            - [[page_publish_status]]         # → the placeholder item
        dashboard_widgets:
            - [[my_calendar]]                 # → the widget in dashboards.yml
        processes:
            - [[schedule_event_reminder]]     # → the process definition
```

Hover on a feature name shows where it is defined and its toggle.

Not followed: `commands`, `cron_jobs`, `mq_topics`, `navigation_items` and `sidebar_widgets`.

## Placeholders

```twig
{% placeholder [[scripts_before]] %}
{{ placeholder('[[view_navButtons]]') }}
```

→ the placeholder in every `placeholders.yml` that adds items to it. Hover lists the items.

```yaml
placeholders:
    placeholders:
        [[page_title_after]]:                 # lists the files and templates that use the placeholder
            items:
                [[page_publish_status]]:      # → the item below
                    order: 200
    items:
        [[page_publish_status]]:              # lists the placeholders and features that use the item
            template: '[[@@OroLabPublish/Widget/entityPublishStatus.html.twig]]'   # → the template
            applicable: '@[[oro_ui.placeholder.filter]]->[[isInstanceOf]]($entity$, [[Oro\Bundle\CMSBundle\Entity\Page]])'
            action: [[Oro\Bundle\SalesBundle\Controller\B2bCustomerController::accountCustomersInfoAction]]
            acl: [[[password_management]]]    # → the ACL
```

`applicable:` goes to the service, to the method, and to a class among the arguments. `action:` goes to the
controller method.

## Search

```yaml
search:
    [[Oro\Bundle\UserBundle\Entity\User]]:    # → the class
        route:
            name: [[oro_user_view]]           # → the route
        search_template: '[[@OroUser/Search/result.html.twig]]'
```

In `website_search.yml` the entity classes are the top-level keys; they go to the class too.

Hover on an entity key lists every `search.yml` and `website_search.yml` that configures the entity, with its
alias. **Find references** on the key lists the same files.

## Entities

In `entity.yml` and `entity_config.yml`, class names go to the class: the keys of `entity_aliases`,
`exclusions`, `virtual_fields` and `virtual_relations`, and the classes in their `query` joins:

```yaml
- { join: [[Oro\Bundle\ShoppingListBundle\Entity\ShoppingList]], alias: shoppingList }
```

## Processes

```yaml
processes:
    definitions:
        [[dotmailer_email_campaign_creation]]:        # lists the triggers and features that use it
            entity: [[Oro\Bundle\DotmailerBundle\Entity\Campaign]]   # → the class
            exclude_definitions: [[[dotmailer_email_campaign_creation]]]   # → the definition
    triggers:
        [[dotmailer_email_campaign_creation]]:        # → the definition
            - { event: create }
```

## Dashboards

```yaml
dashboards:
    widgets:
        [[my_calendar]]:                      # lists the features that use the widget
            route: [[oro_calendar_dashboard_my_calendar]]   # → the route
            acl: [[oro_calendar_view]]        # → the ACL
    dashboards:
        main:
            twig: '[[@OroDashboard/Index/default.html.twig]]'   # → the template
```

## Other config files

| File | What works |
| --- | --- |
| `acl_categories.yml` | A category key lists its uses. `category:` in `acls.yml` and in `#[Acl(category: '...')]` goes to the category. |
| `permissions.yml` | Classes in `apply_to_entities` and `exclude_entities` go to the class. |
| `charts.yml`, `twig.yml` | Template names go to the template. |
| `query_designer.yml` | Entity classes, and `expr: '@Class'`, go to the class. |
| `cache_metadata.yml` | The top-level class keys go to the class. |
| `sanitize.yml` | Nothing: it names database tables and columns. |

In every file under `Resources/config/oro/`, `'@service->method()'` and `'@service::method'` go to the service
and to the method.

## Limits

- Uses in PHP are read from the project's `src/` only, not from `vendor/`.
- In PHP, a field name is only recognised as the argument of `->get()`, `->set()` or `->reset()`. A name held
  in a constant (`->get(self::KEY)`, `Configuration::getConfigKeyByName('x')`) is not followed.
- Settings are read from `SettingsBuilder::append($node, [...])` with a literal array. An array built in a
  variable or by a method is not read.
- A string that is also a service id, a parameter or a route keeps that meaning.
- The first "list uses" of a system configuration field reads the YAML files of all bundles once (about half a
  second on a large project); later requests are immediate.
