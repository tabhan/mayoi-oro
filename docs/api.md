# API configuration (`api.yml`, `api_frontend.yml`)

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

Works in every `Resources/config/oro/api.yml`, `api_frontend.yml` and other `api_*.yml` file of a bundle.

```yaml
# ShoppingListBundle/Resources/config/oro/api_frontend.yml
api:
    entities:
        Oro\Bundle\ShoppingListBundle\Entity\ShoppingList:   # ← the class, and the other api files that configure it
            documentation_resource: '@OroShoppingListBundle/Resources/doc/api_frontend/shopping_list.md'   # ← the file
            fields:
                name:                            # ← the property it maps to: ShoppingList::$label
                    property_path: label         # ← ShoppingList::$label
                items:
                    property_path: lineItems     # ← ShoppingList::$lineItems
                subTotal:
                    property_path: _             # hover: a computed field, not mapped to a property
            actions:
                update:                          # hover: PATCH /api/{entity}/{id}
                    acl_resource: oro_shopping_list_frontend_update   # ← the ACL resource
            subresources:
                items:                           # ← the association ShoppingList::$lineItems; hover: target and URLs
                checkout:
                    target_class: Oro\Bundle\CheckoutBundle\Entity\Checkout   # ← the class
```

- **Entities.** An entity key opens the PHP class; when other files configure the same entity (its
  `entity_aliases` entry, the `api_frontend.yml` of another bundle), the list offers them too. Hover lists every
  file that configures the entity, with the sections each one sets and its aliases.
- **Fields.** A field name opens the property of the entity class, also when it is declared in a parent class or
  a trait; a field with a `property_path` opens the property it maps to. When there is no property, the getter
  (`getTotal()`, `isActive()`, `hasItems()`) opens instead.
- **Paths.** In `customer.region.code`, each segment opens its own property; associations are followed through
  Doctrine's `targetEntity`, the property's type or its `@var`. Nested `fields` belong to the target entity. The
  same works in `filters`, `sorters`, `order_by`, `depends_on`, `identifier_field_names` and
  `inner_join_associations`.
- **Classes.** `target_class`, `request_target_class`, `override_class`, `form_type` and a class in `data_type`
  open the class.
- **Others.** `documentation_resource` opens the Markdown file, `form_event_subscriber` the service, `acl_resource`
  the ACL resource.
- **Hover** on an action name explains the action, its HTTP method and URL, and whether it is disabled here; on a
  sub-resource, its target entity and URLs. URLs use the alias from `entity_aliases` of the same API type; an
  alias Oro generates by default shows as `{entity}`.

## Limitations

- Only block-style YAML is followed (one key per line); a one-line `{ property_path: label }` map is read for a
  field's own options.
- A computed field (`property_path: _`) and an extended field open nothing; the hover says so. Enum classes
  (`Extend\Entity\EV_...`) have no PHP source to open.
- Plain values such as `data_type: money` or `exclusion_policy: all` open nothing. Hovering an `exclusion_policy`
  value explains it.
- Navigation starts from the YAML files: a PHP entity class does not list its API configuration.
