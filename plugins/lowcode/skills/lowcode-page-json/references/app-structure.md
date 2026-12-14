# A lowcode app: several views on one route

Contents: what an app is, layout on disk, view conventions, navigation between views, the build-and-wire command, per-view checklist.

## What an app is

An app is one folder of page JSON, one file per view. Pages are served by the backend; locally they go into the shell's git-ignored `apps/shell/config/page-overrides/`:

```
apps/shell/config/page-overrides/
  overrides.json          route inside an application -> page file
  <dir>/<view>.json       one page JSON per view
```

`overrides.json` maps a route inside an application (`/app/:application/:uiApplication/...`) to a file, and one file can serve several routes (`"x/create"` and `"x/:id/edit"` both to `form.json`). `:name` segments are route params, read in scripts as `app.URL.params.name`. A route the application already has gets its content replaced, any other is added, and the routes apply to every application. The shell dev server rereads the folder on every reload; a broken file is named in the dev server output and the browser console (`docs/LOCAL_SETUP.md`, "Page overrides").

## Plan the views before building any

| View | Route | Typical content |
|---|---|---|
| `list` | `/<name>` | title, create button, search, sort menu, filter, server-paginated table |
| `form` | `/<name>/create`, `/<name>/:id/edit` | one JSON for both; `:id` present means edit |
| `preview` | `/<name>/:id` | read-only cards of label/value rows |
| other | `/<name>/<view>` or `/<name>/:id/<view>` | dictionary items, merge screens |

Use one `form` view for create and edit unless the two really differ. Two near-identical JSONs drift apart (older pages had both and they drifted).

Decide up front which actions each view exposes and where each one navigates, then list the modals, since modals are per view, not shared.

## Conventions every view follows

Js file and query names, and how they are grouped into folders, are in `references/scripts-and-queries.md`.

- **Same `constants`** in every view: `GRAPHQL_URL` (and the other endpoints). There is no `basePath`: navigation is relative to the current URL (`'create'`, `` `${id}/edit` ``, `'..'`, `'../..'`), so it works under any application and workspace. Table and rules: `references/data-and-queries.md`, "Navigation".
- **Same block names across views** for the same role: `InputSearch`, `TableX`, `MenuSorting`, `FilterX`, `ModalX`. Scripts reach blocks by name, so semantic names are what make a script readable and copyable between views.
- **`constants.id` and the page `init`.** `constants` exports `id` (`app.URL.params?.id || null`); the page `init` (`page({ init })`, not a js file) calls `<file>.load()`, an exported function that loads the record when there is an id. In editor mode (`app.mode === 'editor'`) there is no route param, so `id` falls back to a real id so the preview has data. See `references/script-files.md`.
- **List data** lives in a `table` (`getData()` resets to page 1 then runs the query; `getVariables()` / `getWhere()` builds it), `sorting` (options + `getOrderBy()`), `filter` (applied vs draft selection). See `examples/nomenclatures-list`.
- **Modals** each get a js file owning an `item` state, `toggleModal(item)`, `close()`, `onSubmit()` and a `loading` state. `close()` closes first and clears fields after ~100ms so the content does not flash empty; it skips the clear if the modal was reopened meanwhile. See `examples/dictionary-items`.
- **Mutations** check `error`, then check the returned key (`data?.item?.fcp_id`) because Hasura returns `null` for a row the user may not touch, then `app.showAlert(..., 'success' | 'error')`, then re-run the list query.
- **Cascades:** when a parent row owns child rows, delete the children first (`deleteDictionaryItems`, then `deleteDictionary`).
- **One panel, several entry points: reuse it with a mode.** When two flows open nearly the same drawer or modal (grant a role to employees from the role vs. pick the role first from the employees tab), keep one panel and give its js file a `mode` state. The differences become bindings on `mode` (an extra role `Select` shown only in one mode, the title, the submit label, what is reloaded after saving) and two openers (`open(role)`, `openForEmployees()`) that set the mode and share one `show()` reset. A second copy of the panel duplicates the selection and submit logic and drifts. Conditional fields follow the chosen record, for example a workgroup select shown only when the chosen role has a workgroup condition, and reset when the role changes.
- **Breadcrumbs** come from a `breadcrumbs` returning `[{ id, label }]` and an `onNavigate(id)`; the last label falls back to `'Завантаження...'` while the query loads.
- **Required inputs:** a `notBlank(field)` helper plus `valid` and `dirty` on each field drive `getDisableSubmit()`.

## Build and wire

Author each view as `work/<name>/<view>/page.ts` inside the skill folder (untracked; when the skill is installed from the plugin cache, use any scratch folder and import the builder by its absolute path instead) with its scripts in a `scripts/` folder, like the folders in `examples/`. One level deeper than `examples/`, so import the builder as `../../../scripts/builder`. Then:

```bash
node $T app <name> <skill folder>/work/<name>
```

For every view it builds, validates and writes `apps/shell/config/page-overrides/<dir>/<view>.json` (`<dir>` is `--out`, default `<name>`), then prints the `overrides.json` entries for the known views (`list`, `form`, `create`, `edit`, `preview`; any other view gets `<name>/<view>`). `--prefix app-manager/:appname` puts the routes under another route. It fails if any view does not validate.

Add the entries to `overrides.json` by hand. Rendering a route needs no dev server: `node $T render <name>/42 shot.png` renders the file `overrides.json` maps to it, with `id` = `42`.

## Per-view checklist

1. Every action in the design goes somewhere (navigate, modal, mutation) or is listed in the report as left inert.
2. Every query used by a view is declared in that view: queries are per JSON, not shared.
3. `validate` passes, including the reference check for script, query and block names.
4. `render` matches the design at the design's content width.
5. Every Table, List and Repeater has an empty state, hidden when there are rows and shown instead of the table when there are none (`references/blocks/table.md`).
6. Every route the views navigate to is in `overrides.json`, and every relative link resolves to one of them from each view's own URL (a view at `/<name>/:id/edit` goes back with `'../..'`, not `'..'`).
