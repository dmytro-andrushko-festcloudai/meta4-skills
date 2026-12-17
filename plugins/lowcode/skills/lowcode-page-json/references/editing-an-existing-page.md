# Editing a big existing page

`scripts/builder.ts` writes a page from scratch: use it for a new page. A page that already exists (a hundred kilobytes of JSON, edited in the editor, ids referenced by scripts and permissions) is changed in place instead.

1. **Keep a copy and the format.** Read the file as it is. Write it back with `JSON.stringify(data, null, 2)` and **no trailing newline** when the original has none (check the last byte); a different indent or a final newline turns the whole file into one diff.
2. **Change it with a script, not by hand.** Write a throwaway Node or Python script that loads the JSON, finds the node by its `type` and `props.name` (never by position or index), changes only what the task needs, and writes the file back. Print what it matched; stop when a selector matches zero or more than one node.
3. **Touch only what changes.** Do not regenerate ids, rename blocks, reorder keys or re-save every script. A new block gets a new id (`crypto.randomUUID()`); everything else keeps its own. See "Keep ids stable" in `SKILL.md`.
4. **Edit code as text.** A script is `root.props.scripts[i].code`; change it with a string replacement that must match exactly once (assert it), so a stale pattern fails loudly.
5. **Check the diff.** `git diff --stat` should list the one file, and `git diff` only the nodes you meant to change. If unrelated lines moved, the format step went wrong.
6. **Validate and render.** `node $T validate <file>` and, for a visible change, `node $T render <file> shot.png`. Problems that were already in the file are not yours to fix silently: report them.

A page whose `.ts` builder source exists can be rebuilt over its committed JSON (ids are copied from it by `stable-ids`). A page that has no builder source is edited with the steps above.

To bring a page to the spacing standard (the root container, 48px at the bottom of forms and lists), see `page-container.md`.
