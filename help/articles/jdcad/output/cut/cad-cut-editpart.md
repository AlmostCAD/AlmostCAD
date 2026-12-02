---
program: jdcad
area: CUT
kind: reference
commands: []
keywords: [edit part, change quantity, change material, rename part]
related: [cad-guide-cut-nesting, cad-cut-addparts]
order: 11
---
# Part Properties

Part Properties changes a part on the cutting list: its name, quantity, material, thickness, rotation rule and priority.

## How to use it
1. Double-click the part's row in the browser, or right-click it and pick **Part Properties…**. A double-click on a part on a sheet opens it too.
2. Change what you need.
3. Click **OK**. It is one Undo step.

The dialog says where the part comes from (Flat pattern, Flat plate, Sketch profile or DXF file). A change here makes its nest out of date: nest it again with [Nest Again](cmd:cut.renest).

A flat pattern or a flat plate offers **From the design** for Thickness: the part follows the design's thickness. A thickness picked from the list stays as picked whatever the design does.

A name another part already has gets a number after it, "Bracket (2)".
