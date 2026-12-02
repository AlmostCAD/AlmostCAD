---
program: jdvector
area: File menu
kind: command
commands: [file.closeAll]
keywords: [close all, close every drawing, close all tabs]
related: [vec-guide-several-drawings, vec-file-close, vec-file-saveall]
order: 160
---
# Close All

Closes every open drawing, one tab after another, and leaves one new empty Untitled drawing.

## How to use it
1. Pick Close All from the File menu.
2. Each drawing with unsaved changes comes up in turn and asks "Save changes to (name)?" with **Save**, **Don't Save** and **Cancel**.
3. **Cancel** on any of them stops there. The drawings already closed stay closed and the rest stay open.

## Tips
- It is grayed out when the only drawing is an empty new Untitled that was never changed: there is nothing to close.
- To save everything first, use [Save All](cmd:file.saveAll).

## Where it is
{{ui:File › Close All}}

{{show:file.closeAll}}
