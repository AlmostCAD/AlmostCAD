---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dm.break, dw.dm.breakAt, dw.dm.splitGap]
keywords: [break drafting, break a line, gap, break at point, split, split element, split with gap, joint gap, br, sl, cut in two]
related: [cad-guide-modify-drafting, cad-dw-dm-trim, cad-dw-dm-join]
order: 66
---
# Break, Break at Point and Split with Gap

## Break (BR)
Click the drafting where the break starts, then where it ends. The part between them goes. On a circle, the part counterclockwise from the first point to the second goes.

## Break at Point (SL)
Click a drafting line, arc or polyline where it splits in two. **SL** splits drafting when drafting is picked, or when no duct is picked and the DRAFT tab is up. Otherwise it splits duct.

## Split with Gap
Click a drafting line where a gap goes. The gap is the **Joint Gap** wide (1" to start), in the units of what you click: real inches on a view, paper inches on the paper.

## Where they are
{{ui:DRAWING › DRAFT › TRIM}} (Break and Split with Gap in its menu) · the keys BR, SL

{{show:dw.dm.break}}
