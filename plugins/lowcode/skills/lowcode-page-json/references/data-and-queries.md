# Data, queries and scripts

Contents: page structure, query nodes, scripts, the `app` object, common list and form patterns, mock-first data, Hasura notes.

## Page document

```json
{ "root": { "props": { "queries": [], "modules": [], "scripts": [] } }, "content": [ /* blocks */ ], "zones": {} }
```

`scripts` are named objects other code reaches by name (`constants`, `table`, `form`). `queries` are named requests reached by name (`getLegalEntities.run()`, `getLegalEntities.data`). Blocks are reached by their `name` (`Table1.setPage(1)`, `Input1.value`), which the builder assigns as `Type1`, `Type2`, ... in creation order. `scripts/builder.ts` exports `page`, `script`, `graphqlQuery`, `node`, `stack`, `text`, `icon`, `button`.

**Naming and folders:** js files are named after their role (`table`, `filter`, `constants`) and, together with the queries, grouped into code-panel folders by area. The rules, the builder calls and a worked example are in `references/scripts-and-queries.md`.

## Query nodes

GraphQL (what every existing page uses):

```json
{ "id": "<uuid>", "kind": "graphql", "name": "getThings", "endpoint": "{{ constants.GRAPHQL_URL }}",
  "operation": "query", "query": "query GetThings { things: schema_things_v1 { fcp_id name } }",
  "variables": "{}", "headers": "{{ { \"Authorization\": `Bearer ${app.token}` } }}", "runOnPageLoad": true }
```

REST: `kind: "rest"`, `url`, `method` (GET/POST/PUT/PATCH/DELETE), `headers`, `body`, `runOnPageLoad`. Bodies are sent only for non-GET and default to JSON.

- `graphqlQuery(name, query, { runOnPageLoad, variables })` in the builder produces the GraphQL node with the endpoint and Bearer header already set. It sets `operation` from the text; existing pages leave `operation: "query"` on mutations and it still works because only `subscription` is treated differently.
- `variables`, `headers`, `endpoint`, `url` and `body` are templates: `{{ }}` bindings are resolved when the query runs, so they can read blocks (`Input1.value`) and other queries. Queries that reference each other run in dependency order on page load.
- A query with `runOnPageLoad: false` runs when a script calls `.run(args)`. Arguments are available as `params` inside its variables (`{{ { "id": params.id } }}`).

## Scripts

A js file is a module: `export function` handlers and getters, `export const x = state(...)` for what the page follows, `update(x, next)` to change it, and a page-level `init` that starts the first load. Full rules and the conversion table are in `references/script-files.md`.

```js
export async function getData() {
  Table1.setPage(1);
  await getLegalEntities.run();
}

export function onEdit() {
  app.navigate(`${Table1.selectedRow.fcp_id}/edit`);
}
```

Conventions from `mdm/legal-entities`: `constants` holds `GRAPHQL_URL` (navigation is relative, so there is no `basePath`: see "Navigation" below); one script per concern (table, filter, form, breadcrumbs, options); a data-shaping script turns the query response into the rows the blocks bind to (`getData()` returning `{ fcp_id, name, ... }[]`), so bindings stay one-liners.

**Every endpoint and service URL lives in the page's constants script, and queries read only from there.** One place to point a page at a mock or another environment:

```js
export const GRAPHQL_URL = app.env.GRAPHQL_URL;
export const SECURITY_SERVICE_URL = app.platformUrl('security-service');
```

GraphQL queries use `"endpoint": "{{ constants.GRAPHQL_URL }}"`; REST queries `"url": "{{ constants.SECURITY_SERVICE_URL }}/api/v1/roles?role={{ encodeURIComponent(params.role) }}"` (inside a template-literal URL: `${constants.SECURITY_SERVICE_URL}`). Never hardcode a host in a query or in `constants` — always derive it from `app`:
- `app.env.GRAPHQL_URL` / `app.env.GRAPHQL_WS_URL` for the GraphQL endpoint (the only two always pre-wired).
- `app.platformUrl(service)` for any other platform service by name (`app.platformUrl('security-service')`) — prefer this over `app.env.SECURITY_SERVICE_URL`, which is just that same call pre-wired for one service and not guaranteed to stay the only one.
- `app.serviceUrl(appName, options)` for a service fabric application's own URL (`app.serviceUrl('orders')`; `{ protocol: 'wss' }` for a subscription endpoint). The tenant it resolves is the stand's tenant, not `app.user.tenant`.

Security-service REST: activate `POST /api/v1/roles?role=<name>`, delete a published role `DELETE /api/v1/roles?role=<name>` (not the `securityservice_deleteRole` Hasura action); a non-2xx response becomes `result.error`.

**Editing a published (active) role never touches it directly** (old Appsmith flow, `role` in `security-service/schemas/role-form.json`): look up a `DRAFT` role with the same name (`getRoleDraft`); if one exists, diff the selection against the draft's own permissions and update the draft; otherwise create a new `DRAFT` with that name and all selected permissions. Only Activate then calls the activate endpoint with the name, and the backend swaps the draft in. When the form opens on a published role that has a draft, load the draft's permissions.

Blocked identifiers apply here too (see SKILL.md). Avoid naming a local `parent`, `top`, `self`.

## The `app` object

Readable in bindings: `app.URL` (`.pathname`, `.query`, `.params`, `.base`), `app.mode` (`'editor'` or `'viewer'`), `app.token`, `app.user` (`.permissions`), `app.vars`, `app.hasPermission(requirements)`, `app.platformUrl(service)` (a platform service's URL by name, e.g. `app.platformUrl('security-service')`), and `app.serviceUrl(appName, options)` (a service fabric application's URL by name, e.g. `app.serviceUrl('orders')`; `{ protocol: 'wss' }` for a subscription endpoint — the tenant resolved is the stand's, not `app.user.tenant`). Only in scripts and actions: `app.copyToClipboard(text)` (async; was `app.copy`, so pages written earlier need the new name), `app.navigate(to, { replace, newTab })`, `app.setSearchParams(patch)`, `app.setVar(name, value)`, `app.showAlert(message, severity)`. Navigate with relative paths (below); a full shell path only to leave the page's own area.

## Navigation

**Navigate relative to the current URL, never through a hardcoded base path.** A page does not know where it is mounted: the shell serves the same JSON under every application (`/uk/app/<application>/<uiApplication>/<route>`), and the editor preview elsewhere. A `basePath` built for one breaks in the others (it also forced a `lng` lookup, and `app.URL` has no `lng`). Relative paths resolve the same everywhere.

`app.navigate(to)` resolves a path without a leading `/` against the **URL**, like folders (React Router `relative: 'path'`, set in `use-viewer-host.ts`), not against the route tree. The route tree differs between hosts (the shell nests routes from Hasura slugs, page overrides add theirs flat), so route-relative links would change meaning per host.

| Page URL | Goes to | Write |
|---|---|---|
| `…/roles` | `…/roles/create` | `app.navigate('create')` |
| `…/roles` | `…/roles/<id>/edit` | ``app.navigate(`${id}/edit`)`` |
| `…/roles/create` | `…/roles` | `app.navigate('..')` |
| `…/roles/<id>/edit` | `…/roles` | `app.navigate('../..')` (the page is two segments deep) |
| `…/permissions` | `…/roles/<id>/edit` | ``app.navigate(`../roles/${id}/edit`)`` |

Count the segments of the page's own URL: each `..` removes one. A form used for both create (`…/create`) and edit (`…/:id/edit`) needs both: ``app.navigate(constants.roleId ? '../..' : '..')``.

The older pages mirrored in `examples/` (nomenclatures, dictionaries, taxonomies) still build links from `constants.basePath`; use the relative form in new pages and do not copy the `basePath` constant.

Keep absolute paths (`/uk/...`) only for a target outside the page's own area; other hosts mount it elsewhere. Relative links need nothing beyond a route per view (an `overrides.json` entry locally), and the shell builds the same URLs from the Hasura view slugs, so create the views with slugs that match the links (`:id/edit`, not `edit/:id`).

## Binding a list or table to a query

Server-side list (from `page-overrides/mdm/legal-entities/list.json`): the query takes `offset`, `limit`, `order_by`, `where` built in its `variables` binding from `Table1` page/size state, the search `Input1.value` and filter widgets, plus a `<root>_aggregate` field for the total. The Table binds `data` to `{{ getX.data.<alias> }}`, `totalCount` to `{{ getX.data.total.aggregate.count }}`, `serverSidePagination: true`, and `onPageChange` to `{{ getX.run() }}`. Re-run the query after changing filters and reset with `Table1.setPage(1)`.

- **Every variable sent must be declared in the operation, and used.** Adding `offset` to `variables` without `$offset: Int` in the query header and `offset: $offset` on the root field fails with `unexpected variables in variableValues: offset`.
- **Never fetch a whole people-sized table into a picker.** Lists of employees, principals and similar must page and search on the server. A `limit: 100` with no offset silently hides everyone after the first hundred.
- **Search across several fields, word by word.** Split the input on spaces and require every word to match one of the fields; email lives on a relation, which Hasura filters through like a column:

  ```js
  const terms = (InputSearch.value || '').trim().split(/\s+/).filter(Boolean);
  const where = {
    _and: terms.map((term) => ({
      _or: [
        { second_name: { _ilike: `%${term}%` } },
        { first_name: { _ilike: `%${term}%` } },
        { persons_fcp_id_principals: { contact_principal_fcp_id_array: { contact_source: { _ilike: 'Email' }, contact_value: { _ilike: `%${term}%` } } } },
      ],
    })),
  };
  ```

- **A server-paged picker with a "Selected" tab** (`TableEmployees` in `security-roles.json`): keep the selection in a script map keyed by id, so it survives page changes and new searches. Bind `serverSidePagination: "{{ access.tab !== 'selected' }}"` so the selected tab pages in the browser over the map. Reset with `TableEmployees.setPage(1)` on open, on search, on page-size change and on tab change, and re-fetch when going back to the "all" tab.

## Checking a query or mutation result

`await getX.run()` never rejects and resolves to `{ data, error }`; it has no `errors` field. GraphQL and HTTP errors arrive as the `error` string. `if (result?.errors?.length)` is always false and swallows every failure, so check `if (result?.error) throw new Error(result.error);`.

**A Hasura mutation that changed nothing is not an error.** Row permissions, a wrong id or a filter that matches nothing return `affected_rows: 0` or a `null` `*_by_pk` result with no `error`. After the `error` check, always confirm the mutation did something, and throw a user-facing message if it did not:

```js
const result = await assignRole.run({ usersToAdd });

if (result?.error) throw new Error(result.error);

if (!result?.data?.insert_securityservice_person_roles_v0?.affected_rows) {
  throw new Error('Не вдалося надати роль');
}
```

- `insert_*`, `update_*`, `delete_*` with `where`: `affected_rows > 0`.
- `*_by_pk` (delete or update by id): the returned `fcp_id` is not null.
- `insert_*` with `returning`: `returning[0].fcp_id` is not null.
- When several mutations run in one operation, check each one only when it had work to do: `if ((toDelete.length && !deleted) || (toAdd.length && !added))`. A delete of optional child rows that may legitimately match nothing is not checked; the parent's result is.
- Hasura actions (`securityservice_deleteRole`, activate) return a custom shape. Ask what a failure looks like instead of guessing a check.

Forms: `examples/nomenclatures-form` serves create and edit from one page. `constants.id` holds `app.URL.params.id`, the page `init` calls `form.load()` which loads the record when there is an id, lookup queries run on page load, and `form` computes the submit-disabled state from each field's `valid` and `dirty` and performs the mutations. `mdm/legal-entities/form.json` does the same. Do not reinvent it.

Modals (`examples/dictionary-items`): one js file per modal owns an `item` state, `toggleModal(item)`, `close()`, `onSubmit()` and a `loading` state (never name a state `currentItem`: the engine reserves it); the modal's fields are reset after the close animation, and the list is re-fetched after a successful mutation.

## Dependent mutations: keep the created id so a retry cannot create a second record

When a submit runs several mutations one after another and the later ones need the id the first one returned (create the entity, then its address, then its contacts), a failure in a later step leaves the first record saved. The form is still on screen with the same data, so pressing Save again runs the create again and makes a duplicate. Every such submit follows these rules:

1. **Store the id as soon as the create returns**, in a state (`export const createdId = state(null)`; `update(createdId, id)`), before the next step runs. The next call picks `const entityId = constants.id || createdId` and takes the update path when it is set, so edits made between attempts are applied to the same record instead of creating a new one.
2. **Run the steps in order with `await`, not `Promise.all`.** In parallel, one step can succeed while another fails, and the retry then repeats the step that succeeded (duplicate contacts, a second address link). Put the step that writes the most rows last, and make each step a single request where possible, so a failed step saved nothing and is safe to repeat.
3. **Make each step safe to repeat.** Look up before inserting (find the existing address, then insert only if there is none) and keep the id a step returns (`update(affiliationId, data.affiliation.fcp_id)`) so the retry updates that row instead of inserting another. Do not rely on data re-fetched by the page, it is not reloaded between attempts.
4. **Navigate and show the success alert only after the last step.** On a failure show the error alert, stay on the page, keep the stored ids, and leave the Save button enabled so the user can retry.
5. **Reset the stored ids when the form is closed or reopened** (a page remount does it; a modal needs an explicit reset in its `show()`).

Reference: `onSubmit` in `apps/shell/config/page-overrides/mdm/legal-entities/form.json` (`createdId`, address then contacts, `affiliationId`).

## Mock-first data

When the API is not ready, put the data in a script and bind to it exactly as if it were a query result, so swapping in the real query changes only the binding: `data: '{{ items.rows }}'` becomes `'{{ getItems.data.items }}'`. `examples/nomenclatures-preview/scripts/*.txt` shows the shape: small scripts that return the label/value rows a `Repeater` renders. Always say in the report which parts are mock.

## Hasura notes

- **Reading live Hasura yourself:** propose it to the user first (URL plus an admin secret for dev) and, **before every request, say what you will read, which data, and why**, then wait for a yes. Only `query` operations (including `__type` / `__schema` introspection) and the read-only metadata export (`POST /v1/metadata`, `export_metadata`) are allowed; mutations are never sent by the agent, not even against an id that does not exist. When the page needs a mutation checked, write it out for the user to run. Reads are worth asking for: introspection is how you confirm a field or column type before the page ships (`resolved_at` turned out to be `timestamp`, not `timestamptz`, and `people_organizations_v0` has no `name`; the workgroup name is `people_workgroups_v1.name`), and the metadata is how you learn the real write rules per table (see `permissions.md`). A soft-deleted flag such as `securityservice_workgroups_v1.deleted` is a nullable boolean: confirm it by introspection and filter in the query, not in script after paging.
- **Soft-deleted rows belong in the `where`, not in a `.filter()`.** Filtering a paged list in the script after the fetch makes pages come back short or empty and breaks infinite scroll (a short page is read as the end). Put the condition in the query: `_or: [{ deleted: { _eq: false } }, { deleted: { _is_null: true } }]` (a column that is `null` means not deleted).
- **Request headers** used in development: `x-hasura-admin-secret`, `x-hasura-tenant-id: 1` and `x-hasura-allowed-principal_fcp_id: {<principal fcp_id>}`. Audited tables refuse writes without the principal header (`audit_created_by` cannot be filled) and refuse a `tenant_id` in the payload: it must come from the session header.
- **Alias every root field, in queries and mutations, with a name that has no version.** `things: schema_things_v1` makes `data.things` stable, so a table version bump touches only the query text and no script. Do the same for mutations (`assigned_roles: insert_securityservice_person_roles_v0`, `removed_roles: delete_...`), whose results scripts read for `affected_rows`; an unaliased `insert_..._v0` forces every caller to change on a version bump. Never put the version in the alias (`role_permissions_v1:`). Variable type names (`..._bool_exp`, `..._insert_input`) carry the version too but live inside the query node, so they are part of the one place to edit. **Alias nested relations too**: Hasura's generated names (`rolepermission_role_fcp_id_array`, `persons_fcp_id_principals`) are long and embed the table names, so alias every one the page reads and have scripts use only the alias. **Plural for an array, singular for an object**: `role_permissions`, `emails`, `photos`, `condition_values` for `_array` relations and lists, `person`, `principal`, `permission`, `condition_field` for single-object relations; a mutation root such as `insert_*`/`delete_*` with a `where` returns one `{ affected_rows, returning }` object, so its alias is singular (`assigned_role`, `removed_condition`). Name a filtered contact list for what the filter picks (`photos`, `emails`), not for the generic column. Use the same alias for the same relation in every query, because scripts shared between queries read it. Keep real field names in a `where`: an alias does not apply there.
- Use `<root>_aggregate { aggregate { count } }` for totals.
- Table names carry a schema prefix and a version (`businessmngt_legal_entities_v1`, `meta4dev_widgets_v0`) and versions change. Take names from a query the user has run against the target environment. Versions are per table, not per schema: `securityservice_role_permissions_v1` sits next to `securityservice_roles_v0`. When fixing one version, fix it in every page that names that table.
- Some schemas are permission-denied when queried directly (for example `permission denied for schema ui_artifact_v0`); reach that data through a relation from an allowed table. When a query fails with permission errors, ask for a working query instead of guessing.
- Relation field names are generated (`<child_table>_<fk_column>_array`, `<parent>_<fk>_<table>`); copy them, do not derive them.
- **Ids are `String`, not `uuid`.** `fcp_id` and the other id columns are typed `String` in this Hasura, so declare query variables as `$id: String!` even though the values look like UUIDs. `uuid!` fails with a variable type mismatch.

## Data rules found on real pages

### Check enum values against a real response before mapping them

Hasura returned `status: "PUBLISHED"`, not the `publish` a design label suggested. Map case-insensitively in the script and send the real value in `_in` filters. Audit columns such as `audit_updated_by` can be `null`; render a dash, and do not build lookups from null ids.

### Never paste `x-hasura-admin-secret` into page JSON

Page JSON ships to every browser. Headers are `Authorization: Bearer ${app.token}` only; if a table is not readable, fix the Hasura permission.

### Script state and mock lists

a js file keeps its list in state (`export const items = state([...])`, `export const mode = state('edit')`) and bindings re-render when `update` changes it. A mock CRUD page keeps `items` in state, derives the rows in one exported `rows` value or a `getRows()` function (search, filters, sort, then map to display fields) and writes `update(items, (list) => [...list, row])` in `save()` and `update(items, (list) => list.filter(...))` in `confirmDelete()`. Fill a modal form by calling `Input.setValue(...)` and `RadioGroup.setValue(...)` before `Modal.setOpen(true)`.
