# Responsive pages: the `adaptive` prop

A block keeps its desktop values in its normal props. Values for a tablet and a phone go under one extra prop, `adaptive`, and only for the fields that are marked adaptive. There are no CSS media queries to write and no separate page per device.

```json
{
  "type": "Stack",
  "props": {
    "name": "StackToolbar",
    "direction": "row",
    "gap": "16px",
    "padding": "0",
    "adaptive": {
      "tablet": { "gap": "12px" },
      "mobile": { "direction": "column", "padding": "16px", "widthMode": "fill", "width": "" }
    }
  }
}
```

## How a device is chosen

| Device | Viewer (real window) | Editor switcher |
|---|---|---|
| desktop | wider than 1023.98px | any width |
| tablet | up to 1023.98px | 768px |
| mobile | up to 767.98px | 390px |

The viewer reads `window.matchMedia` with the `PHONE` and `TABLET` breakpoints of `@meta4/ui` and updates when the window crosses one. A module block shares the device of its page.

## Which values apply

- Desktop is the base props. `adaptive` has two keys only: `tablet` and `mobile`.
- **Tablet** = base props + `adaptive.tablet`.
- **Mobile** = base props + `adaptive.tablet` + `adaptive.mobile`. A phone inherits what you set for the tablet and overrides it, so set a value on `tablet` when both small screens need it, and on `mobile` only when the phone differs.
- A device holds only the keys the author wrote; everything else falls through to the level above, so do not repeat the desktop value.

## Which fields can be adaptive

Only fields the block declares `adaptive: true`. `tool.mjs validate` reports any other key (`adaptive.mobile.<key> is not adaptive on <Block>`) and any device other than `tablet` and `mobile`.

- **Every block** (layout fields): `width`, `widthMode`, `minWidth`, `maxWidth`, `height`, `heightMode`, `minHeight`, `maxHeight`, `margin`, `padding`, `horizontalAlign`, `verticalAlign`, `hidden`.
- **Stack**: also `direction`, `gap`, `wrap`.
- **FileViewer**: `height`, `heightMode`.

`tool.mjs props <Block>` does not list them; the declaration does (`adaptive: true` on the field). Colours, text, `visible`, data and handlers are not adaptive: use one binding for them, or show two blocks and hide one per device (below).

## `hidden` is not `visible`

`adaptive.<device>.hidden: true` hides the block with `display: none` on that device while it stays mounted and keeps its state. `visible` is a binding for logic (permissions, data), not for a screen size. Use `hidden` per device for "desktop sidebar, no sidebar on a phone".

## Patterns used in the existing responsive pages

- A row of controls becomes a column on a phone: `mobile: { direction: 'column' }`, plus `gap: '8px'`.
- A fixed-width column fills the line: `mobile: { widthMode: 'fill', width: '' }` (clear `width` or the old fixed width wins).
- Page and card padding shrinks: `mobile: { padding: '16px' }`.
- A toolbar wraps instead of overflowing: `mobile: { wrap: true }`.
- A secondary action leaves the line: `mobile: { hidden: true }` or `tablet: { hidden: true }`. Put the same action in a menu that is `hidden` on desktop when it must stay reachable.
- A tablet-only collapse: `tablet: { direction: 'column' }` then the phone inherits it.

## Build, check, render

- In a builder `page.ts` pass `adaptive` as a prop of `node`/`stack`; the builder copies props as given.
- `node $T validate page.json` checks the keys above.
- Render each device by width; the harness window width decides the device:

```bash
node $T render page.json desktop.png --width 1232
node $T render page.json tablet.png --width 800
node $T render page.json mobile.png --width 390 --height 800
```

Compare mobile and tablet with the design for that device, not the desktop frame. A page that renders "no access" without `--token` shows nothing responsive: pass a token (`--token <jwt>`) or render a page without the permission gate.
