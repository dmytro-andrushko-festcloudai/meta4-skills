# Remote and module blocks

A page can hold blocks that are not in the block registry. `tool.mjs validate` does not look them up there; it checks only what it can know.

| Type | What it is | Where its contract is |
|---|---|---|
| `remote_<app>__<block>` (for example `remote_kaoto__data-mapper`) | a block another remote app exposes to pages | the app's `remote.descriptor.ts` lists its blocks; each one is a `defineBlock({ id, inputs, slots, value, ... })` in `apps/<app>/src/blocks/<block>/*Contract.ts` |
| `module_<id>` | a module: a reusable page fragment with its own inputs and outputs | the module's JSON, `root.props.module.contract.inputs` and `outputs` |

Read the contract before writing the node; do not guess its props.

## Remote blocks

- The type is `remote_` + the app name + `__` + the block `id` from its contract.
- **`inputs`** of the contract are props of the node, bound like any prop (`{{ ... }}`). An input with a `default` may be left out.
- **`slots`** (for example `headerActions`, direction `row`) are arrays of blocks, like every slot: `headerActions: [ <Button>, ... ]`.
- **A block with a `value`** (`value: 'string'` in the contract, as in `data-mapper`) keeps one value per record. It renders **nothing** until `recordId` is set, and the editor shows "set Record ID". So give it `recordId` (a stable string: the id of the entity being edited, bound with `{{ }}` when it comes from the page) and `defaultValue` (what the block shows before the user edits; the saved edit is kept per `recordId`). When `recordId` changes the block remounts with the value of the new record.
- The block reports edits through `onChange({ recordId, value })`; handle it in a js file to save the value.
- The block is shown only if the user has the permission its contract declares; otherwise a viewer renders nothing.
- `validate` skips the prop check for these blocks, still compiles their bindings and visits blocks inside their props, and reports a remote block whose contract has a `value` but no `recordId`.

```json
{
  "type": "remote_kaoto__data-mapper",
  "props": {
    "name": "DataMapperService",
    "recordId": "{{ editor.serviceId }}",
    "defaultValue": "{{ editor.mapping }}",
    "sourceSchema": "{{ editor.sourceSchema }}",
    "targetSchema": "{{ editor.targetSchema }}",
    "header": true,
    "headerActions": [],
    "onChange": "{{ editor.saveMapping(value) }}"
  }
}
```

## Module blocks

- The type is `module_<id>` where `<id>` is the module record's id.
- The props are the module's `contract.inputs`; its `outputs` are read by name like a block's public values.
- `validate` does not know the module's inputs, so check them in the module JSON yourself and run `render` to see the result.
