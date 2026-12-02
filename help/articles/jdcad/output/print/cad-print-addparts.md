---
program: jdcad
area: PRINT
kind: command
commands: [print.addParts]
keywords: [print bodies, plate, add to plate]
related: [cad-guide-printing, cad-print-slice, cad-print-settings]
order: 20
---
# Add Parts

Add Parts puts bodies on the plate shown and arranges them on the bed. A solid is printed from its triangles at a fine refinement; a mesh body as it is.

## How to use it
1. Click **Add Parts**. The design shows while the dialog is open.
2. Pick the bodies (bodies picked before are taken), and click **OK**. The plate shows again with the parts arranged.

## Options
- **Bodies**: the bodies to print. A body on a plate already is left out.

## When it refuses
- A body already on the plates: "Those bodies are on the plates already".

## Where it is
{{ui:PRINT › SETUP › PARTS}}

{{show:print.addParts}}
