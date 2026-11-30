# Actions, conditions, datagrid types and the Oro picker

Oro resolves many names in its YAML config through tagged services: the `'@name'` keys of actions and conditions, and
the `type` names of datagrids. The plugin takes you from such a name to the PHP class behind it.

In every example, `[[ ]]` marks the part to click. Use any of:

- **⌘-click (Mac) / Ctrl-click (Windows/Linux)** on the name, or
- put the cursor on it and press **F12**.

Hover over the name to see what it is without leaving the file.

## Action and condition keys

Works in `actions.yml`, workflow files, `processes.yml` and any other YAML config outside the layout updates.

```yaml
# src/Acme/Bundle/DemoBundle/Resources/config/oro/actions.yml
operations:
    acme_demo_send:
        preconditions:
            '[[@and]]':
                - '[[@not_blank]]': $.data
                - '[[@equal]]': [$.data.status, open]
        actions:
            - '[[@call_service_method]]':
                service: acme_demo.sender
                method: send
            - '[[@run_action_group]]':
                action_group: acme_demo_notify
```

| Click | Opens |
| --- | --- |
| `@and` | `Oro\Component\ConfigExpression\Condition\Andx` |
| `@not_blank` | `Oro\Component\ConfigExpression\Condition\NotBlank` |
| `@equal` | `Oro\Component\ConfigExpression\Condition\EqualTo` |
| `@call_service_method` | `Oro\Component\Action\Action\CallServiceMethod` |
| `@run_action_group` | `Oro\Bundle\ActionBundle\Action\RunActionGroup` |

Your own actions and conditions work the same way, as soon as their service has the tag:

```yaml
# Resources/config/services.yml
services:
    acme_demo.condition.can_send:
        class: Acme\Bundle\DemoBundle\Condition\CanSend
        tags:
            - { name: oro_action.condition, alias: acme_can_send }
```

```yaml
        preconditions:
            '[[@acme_can_send]]': $.data      # opens Acme\Bundle\DemoBundle\Condition\CanSend
```

Details:

- The name is looked up among the services tagged `oro_action.action` and `oro_action.condition`. An alias with
  several names (`alias: eq|equal`) registers each of them.
- A name that is both an action and a condition (for example `@configurable`) opens the condition under
  `conditions` / `preconditions`, and the action under `actions` and the like.
- Inline maps work too: `conditions: { '[[@equal]]': [$a, 1] }`.
- Hover shows the kind (action or condition), the class, the service id, the file and line of the tag, and the first
  paragraph of the class's doc comment.
- **Find References** on a key lists the tag and every `'@name'` key in the config files of the project and of the
  vendor bundles.
- In a service file, **F12** on the alias of such a tag lists the keys that use it:

  ```yaml
              - { name: oro_action.condition, alias: [[acme_can_send]] }
  ```

- If the class is not found through Composer autoload, the jump goes to the tag in the service file.

## Datagrid type names

Works in `Resources/config/oro/datagrids.yml` and in the layout themes' `config/datagrids.yml`.

```yaml
datagrids:
    acme-demo-grid:
        source:
            type: [[orm]]
        columns:
            name:
                type: [[twig]]
                frontend_type: html
                template: '@AcmeDemo/Datagrid/name.html.twig'
        properties:
            view_link:
                type: [[url]]
                route: acme_demo_view
        filters:
            columns:
                name:
                    type: [[string]]
        actions:
            view:
                type: [[navigate]]
                link: view_link
        mass_actions:
            delete:
                type: [[delete]]
```

| Click | Where | Tag of the service | Opens (example) |
| --- | --- | --- | --- |
| `orm` | `source.type` | `oro_datagrid.datasource` | `OrmDatasource` |
| `twig`, `url` | `columns.*.type`, `properties.*.type` | `oro_datagrid.extension.formatter.property` | `TwigTemplateProperty`, `UrlProperty` |
| `string` | `filters.columns.*.type` | `oro_filter.extension.orm_filter.filter` | `StringFilter` |
| `navigate` | `actions.*.type` | `oro_datagrid.extension.action.type` | `NavigateAction` |
| `delete` | `mass_actions.*.type` | `oro_datagrid.extension.mass_action.type` | `DeleteMassAction` |

Details:

- In a grid whose `source.type` is `search`, a filter type opens the search filter (tag
  `oro_search.extension.search_filter.filter`) when there is one of that name.
- The one-line form works too: `name: { type: [[string]], data_name: p.name }`.
- `frontend_type` (`html`, `integer`, `boolean` ...) is not followed: these names are handled in JavaScript, no
  service stands behind them.
- Hover shows the kind of type, the class, the service id and where the tag is.

## Go to Oro Definition

A picker over the Oro definitions of the project and its vendor bundles: datagrids, operations, action groups, ACL
resources, workflows and menus. Each row shows the name, the type, and the file and line. Choosing a row opens the
definition.

- **Mac:** ⌥⌘O (Option-Command-O)
- **Windows/Linux:** Ctrl+Alt+O
- or run **Go to Oro Definition** from the command palette.

Type part of a name to narrow the list, for example `shopping` to see the shopping list grids, operations and ACL
resources together.

The list comes from the index the language servers build. If the picker says there are no definitions yet, open a PHP,
YAML or XML file of the project so that the index starts, then try again. In an SSH folder the `storagePath` setting
must be relative to the project (the default is).

## Not covered

- Layout updates: their `'@add'`, `'@setOption'` and other `@` keys are layout actions, not tagged services.
- Tags written in XML service files or as PHP attributes.
- Message queue topic names.
