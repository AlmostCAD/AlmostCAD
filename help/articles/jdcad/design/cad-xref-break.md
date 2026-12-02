---
program: jdcad
area: DESIGN
kind: command
commands: [xref.break]
keywords: [break link, make local, unlink design, stop updating]
related: [cad-insert-design, cad-xref-update, cad-derive]
order: 76
---
# Break Link

Break Link makes a linked design this design's own. It no longer updates from its file, and its bodies can be changed like any other.

## How to use it
1. Pick the linked design's component (or its step in the timeline). With only one linked design, it is the one.
2. Click **Break Link** (open the menu under **INSERT**), or right-click the row or the step and pick **Break Link**.

## Good to know
- It is one undo step. The link mark leaves the browser row.
- A Derive step is broken the same way: right-click it in the timeline.

## Where it is
{{ui:DESIGN › SOLID › INSERT}}

{{show:xref.break}}
