---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dm.trim, dw.dm.extend, dw.dm.trimSingle, dw.dm.trimMulti, dw.dm.corner]
keywords: [trim drafting, cut back, extend, run on to, trim extend single element, trim extend multiple elements, trim extend to corner, corner, boundary, cutting edge, tm, ex, tr, shift extend]
related: [cad-guide-modify-drafting, cad-dw-dm-break, cad-dw-dm-fillet]
order: 65
---
# Trim and Extend drafting

## Trim (TM)
Click the piece of drafting to cut away. Every line on the sheet cuts it: drafting, a duct, the background, a view's edges. Before you click, the piece that goes shows orange and what stays shows blue. **Shift** + click carries a line on instead (Extend).

## Extend (EX)
Click near the end of a drafting line, arc or polyline. It runs on to the first line it meets that way. **Shift** + click cuts away instead (Trim).

## Trim/Extend Single Element and Multiple Elements
Click the boundary first. It can be any line: drafting, a duct, a wall. Then click the drafting on the part that stays. It is cut back to the boundary, or it runs on to it when it is short of it.
- **Single Element**: the next click is a new boundary.
- **Multiple Elements**: the boundary stays for every line you click. **Enter** picks a new one.

## Trim/Extend to Corner (TR)
Click two drafting lines on the parts that stay. Each one runs on, or is cut back, to where they meet.

## Where they are
{{ui:DRAWING › DRAFT › TRIM}} (Single Element and Multiple Elements are in its menu) · the keys TM, EX, TR

{{show:dw.dm.trim}}
