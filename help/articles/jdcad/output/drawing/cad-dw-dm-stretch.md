---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dm.stretch, dw.dm.lengthen]
keywords: [stretch drafting, crossing window, move the ends, lengthen, make longer, make shorter, delta, percent, total, dynamic, len]
related: [cad-guide-modify-drafting, cad-dw-dm-trim]
order: 68
---
# Stretch and Lengthen

## Stretch
1. Click two corners of a window over the ends to move.
2. Click the base point.
3. Click where it goes, or type how far: real feet and inches when the base point is on a view, paper inches on the bare paper.

Drafting the window crosses stretches: its points inside the window move and the rest stay. Drafting that is wholly inside the window moves whole.

## Lengthen (LEN)
Click near the end of a drafting line, arc or open polyline to change it. **Mode** decides how:
- **Delta**: adds the length (6" to start). A minus takes it off.
- **Percent**: makes it that much of its length (150 is half as long again).
- **Total**: makes it that long (4' to start).
- **Dynamic**: click near the end, then click where the end goes.

Lengths are in the units of what you click.

## Where they are
{{ui:DRAWING › DRAFT › MODIFY}} menu · the key LEN

{{show:dw.dm.stretch}}
