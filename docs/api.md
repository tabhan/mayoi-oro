## API configuration (`api.yml`, `api_frontend.yml`)

Works in every `Resources/config/oro/api.yml`, `api_frontend.yml` and other `api_*.yml` file of a bundle
(`api_plain.yml`, ...).

Shortcuts: **⌘-click (Mac) / Ctrl-click (Windows/Linux)** or **F12** jumps to the target; hovering shows a short
explanation. In the snippets below, `«...»` marks the part you click or hover.

### Entities

```yaml
api:
    entity_aliases:
        «Acme\Bundle\ShopBundle\Entity\Order»:
            alias: acmeorder
            plural_alias: acmeorders
    entities:
        «Acme\Bundle\ShopBundle\Entity\Order»:
            fields: ...
```

- Click an entity class: opens the PHP class. When other files configure the same entity (its `entity_aliases`
  entry, `api_frontend.yml`, the `api.yml` of another bundle), the list offers them too, so you can jump from one
  bundle's configuration of an entity to the next.
- Hover: every file and line that configures the entity, with the sections each one sets (`fields`, `actions`,
  ...) and its aliases.
- Find references on the key lists the same places plus the options that name the class (`target_class`, ...).

### Fields and property paths

```yaml
        Acme\Bundle\ShopBundle\Entity\Order:
            identifier_field_names: [ «id» ]
            fields:
                «name»:
                    property_path: «label»
                regionCode:
                    property_path: «customer».«region».«code»
                    depends_on: [ «customer.name» ]
                customer:
                    fields:
                        «name»: ~
            filters:
                fields:
                    «label»: ~
            actions:
                get_list:
                    order_by:
                        «customer.name»: ASC
```

- A field name opens the property of the entity class (`protected $label`), also when the property is declared
  in a parent class or a trait. A field with a `property_path` opens the property it is mapped to.
- In a path, each segment opens its own property: `customer` in `Order`, `region` in `Customer`, `code` in
  `Region`. Associations are followed through Doctrine's `targetEntity`, the property's type or its `@var`.
- Nested `fields` belong to the entity the association points to (or to `target_class`).
- The same works in `filters`, `sorters`, `order_by`, `depends_on`, `identifier_field_names`,
  `inner_join_associations`, and for the `fields` of an action or a sub-resource.
- When there is no property, the getter (`getTotal()`, `isActive()`, `hasItems()`) opens instead. A computed
  field (`property_path: _`) or an extended field opens nothing; the hover says so.

### Classes

```yaml
                summary:
                    target_class: «Acme\Bundle\ShopBundle\Api\Model\OrderSummary»
                    data_type: «Acme\Bundle\ShopBundle\Api\Model\OrderSummary»
            form_type: «Acme\Bundle\ShopBundle\Api\Form\Type\OrderType»
            subresources:
                checkout:
                    actions:
                        add_subresource:
                            request_target_class: «Acme\Bundle\ShopBundle\Api\Model\CheckoutRequest»
```

- `target_class`, `request_target_class`, `override_class`, `form_type` and a class in `data_type` open the class.
  Hovering a `target_class` also shows where that entity has its own API configuration.
- Classes inside `form_options` (`data_class`, `entry_type`, constraints) open as in any YAML file.
- Plain values such as `data_type: money` or `exclusion_policy: all` open nothing. Hovering an
  `exclusion_policy` value explains it.

### Services, ACL resources and documentation files

```yaml
            documentation_resource: '«@AcmeShopBundle/Resources/doc/api/order.md»'
            form_event_subscriber: «acme_shop.api.form.order_subscriber»
            actions:
                update:
                    acl_resource: «acme_shop_order_update»
```

- `documentation_resource` opens the Markdown file of the bundle (a single value or each item of a list).
- `form_event_subscriber` opens the service definition (a single id or each item of a list).
- `acl_resource` opens the ACL resource, as everywhere else.

### Actions and sub-resources

```yaml
            actions:
                «delete_list»: false
            subresources:
                «lineItems»:
                    actions:
                        «update_relationship»: false
```

- Hover an action name: what the action does, its HTTP method and URL (with the entity's plural alias when the
  file defines one), and whether it is disabled here.
- Hover a sub-resource name: its target entity and its URLs. Click it: opens the association in the entity class,
  or the `target_class` of a custom sub-resource.

### Limitations

- Only block-style YAML is followed (one key per line); a one-line `{ property_path: label }` map is read for a
  field's own options.
- Extended fields and enum classes (`Extend\Entity\EV_...`) have no PHP source to open.
- URLs in the hover use the alias from `entity_aliases` of the same API type; aliases Oro generates by default are
  shown as `{entity}`.
- Navigation starts from the YAML files; a PHP entity class does not list its API configuration.
