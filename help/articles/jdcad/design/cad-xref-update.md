---
program: jdcad
area: DESIGN
kind: command
commands: [xref.update]
keywords: [get latest, update linked design, refresh reference, reload linked file]
related: [cad-insert-design, cad-xref-break, cad-derive]
order: 75
---
# Get Latest

Get Latest reads the linked designs again: what changed in them comes into this design.

## How to use it
Click **Get Latest** (open the menu under **INSERT**), or right-click a linked design's row in the browser or its step in the timeline and pick **Get Latest**.

## Good to know
- Every linked design and every Derive step is read again, as one undo step.
- A file that cannot be read is said in a toast; what is in the design stays as it was.
- A changed file shows a warning mark on its row until you get the latest.
- It is grayed out when nothing in the design is linked.

## Where it is
{{ui:DESIGN › SOLID › INSERT}}

{{show:xref.update}}
