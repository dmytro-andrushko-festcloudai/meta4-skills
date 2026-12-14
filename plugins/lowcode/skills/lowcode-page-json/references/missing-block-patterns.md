# Patterns for controls the registry does not have

## Visibility keeps or drops state

- Hiding a **parent** (`visible: false` on a `Stack`) removes its children from the tree: they are unmounted and a field's state, such as the `files` of a `Dropzone`, is lost.
- Hiding the **block itself** (`visible: false` on the `Dropzone`) keeps it mounted, so its state survives.

When a value must outlive a hidden section (a tab, a step, a collapsed card), bind `visible` on the block that owns the state, not on the Stack around it, or copy the value into a script `state` before hiding.

## A select that loads its options lazily (cascade select)

There is no `CascadeSelect`. Build it from a `Popover`, a read-only `Input` and a `Tree`:

- `Input` with `readOnly: true` shows the chosen path (`{{ picker.label }}`), and is the `Popover` trigger.
- Inside the popover, a `Tree` binds `nodes` to a `state` of the js file. The first level is loaded by the page `init`. Every branch that has children not yet loaded carries one **placeholder child** (for example `{ id: '<parentId>:loading', label: 'Loading...' }`) so the node shows an expand arrow.
- `onExpandedChange` of the Tree gives `{ expandedIds, node }`. When `node` is a branch whose only child is the placeholder, run the query for it and replace the children with `update(nodes, next)`.
- `onSelectedChange` writes the chosen id and label to the script state and closes the popover (`PopoverX.setOpen(false)`).

Keep the node shape (`id`, `label`, `children`) in one function so the lazy replacement is a pure map over the tree.

## Uploading a file

`Dropzone` reads files itself: `fileEncoding` is `'base64'` by default (set `'binary'` otherwise), and what it read is in `Dropzone.files` (each file is `{ id, name, extension, size, type, data, previewUrl }`, `data` being the base64 string or the binary content).

- Send it with a REST query: `bodyType: 'form-data'` makes the engine send the JSON object of the query body as multipart fields. Without it the body goes out as JSON.
- Bind the query body to the dropzone data: `{{ { file: DropzoneAttachment.files[0]?.data, name: DropzoneAttachment.files[0]?.name } }}`.
- Run it from a js file (`await uploadFile.run()`), check `result.error`, then clear the field with `DropzoneAttachment.clearFiles()`.
- Do not hide the `Dropzone`'s parent between choosing and uploading (see above).
