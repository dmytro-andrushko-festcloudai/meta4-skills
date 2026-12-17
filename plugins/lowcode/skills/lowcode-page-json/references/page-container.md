# Page container: the spacing every page gets

Every page wraps its UI in one root container. This is the team lead's standard, already applied to the order pages (the register and the preview). Do it on every new page, including the pages inside an app, and on an existing page you touch.

> Wrap the whole UI in a container with margin 16 32 8 24 (or padding on the parent container). Lists and forms: 48px at the bottom of the container that overflows, `overflow-x` hidden, `overflow-y` auto. Tables: no extra bottom space. Phone: 0 16 8 16.

## The shape

One root `Stack`, first in `content`, named `StackPage`:

| Prop | Value |
|---|---|
| `direction` | `column` |
| `gap` | `0px` |
| `horizontalAlign` | `stretch` (top-level blocks were full width; `start` shrinks hug blocks) |
| `verticalAlign` | `start` |
| `widthMode` / `heightMode` | `fill` / `hug` |
| `padding` | `16px 32px 8px 24px` |
| `adaptive.mobile.padding` | `0px 16px 8px 16px` |

Everything visible on the page is inside it. **Modals, drawers and action bars stay outside**, as siblings after it in `content`.

## Page types

- **Table page** (a `Table` is the main content, with or without a `List` on the phone): only the padding above. No bottom 48px, no fill on the table: the page scrolls as a whole, agreed with the lead for now.
- **Form, list, preview, tabs page**: also 48px at the bottom of the container that overflows, and `overflow-x: hidden; overflow-y: auto;` (`none` is not a valid value) in its `customCss`. When the whole page is the content, that container is the root: `margin: 0 0 48px`. When one block holds the content (for example `Tabs` with `margin: 12px 0 48px`), put the 48px and the overflow on it and keep the root as for a table page. On the phone there is no 48px: `adaptive.mobile.margin` keeps the old value (`12px 0 0`).

## In the builder

```ts
import { pageContainer } from '../../scripts/builder';

export default page({
  content: [
    pageContainer([breadcrumbs, header, toolbar, table, empty, noAccess]),
    modalBulk,
    actionBarBulk,
  ],
});
// a form or list page
pageContainer([header, tabs], 'form');
```

`pageContainer(children, kind = 'table', props = {})` fills the props above; the third argument overrides any of them. For the container that overflows inside a root, give the block `margin: '12px 0 48px'`, `adaptive: { mobile: { margin: '12px 0 0' } }` and `customCss: 'overflow-x: hidden;\noverflow-y: auto;'` yourself.

`tool.mjs validate` prints a WARNING when the top level is not one root `Stack` with padding. A warning does not fail the run; fix it anyway.

## Do not

- Do not add what the lead rejected: fill tricks, a scroll inside the table, sticky headers, `max-height: 100dvh`, `min-height: 0` or any code change. The only `customCss` this adds is the overflow pair on the overflowing form or list container.
- Do not change `verticalAlign` on a `Table`: it aligns the content of every cell (order numbers and badges jump to the top of the row).
- Full width is not in the page JSON. The application's page layout caps `center` at 1298px and `fullscreen` is switched in the application's page settings.

## An existing page

Follow `editing-an-existing-page.md` and keep every other byte. Helpers in `scripts/`:

```bash
python3 -I $(dirname $T)/page-outline.py "<page.json>"          # first blocks, their spacing, tables and lists, the guessed page type
python3 -I $(dirname $T)/page-diff-props.py before.json after.json   # only the spacing props may differ
```

1. Copy the file to a temp folder first (the baseline).
2. Outline it. If one `Stack` already wraps the page, use it; if the root already has these paddings, leave it and report the differences (for example 48px that also applies on the phone).
3. If the top level has no wrapper, wrap the non-overlay blocks in a new `StackPage` placed first in `content` (new id `Stack-<uuid4>`, name free on the page). When it is unclear whether to wrap, ask once.
4. Apply the spacing for the page type, run the diff script, and report a table (block, prop, was, now). It is not checked in a browser: say that DevTools should show `Padding 16px 32px 8px 24px` on the root, table rows aligned as before, the 48px only after scrolling to the end of a form, and no 48px on the phone.
5. File names are NFD on macOS: normalise a Cyrillic name with `unicodedata.normalize('NFC', name)` before comparing it with a literal.
