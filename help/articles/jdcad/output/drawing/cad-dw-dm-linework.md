---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dm.linework, dw.dm.match, dw.dm.pin, dw.dm.unpin, dw.dm.similar]
keywords: [linework, lw, line style of a background line, hide a line, invisible lines, by category, match properties, ma, copy the look, pin, unpin, pn, up, create similar, cs, same tool]
related: [cad-guide-modify-drafting, cad-dw-dl-style]
order: 70
---
# Linework, Match Properties, Pin and Create Similar

## Linework (LW)
Pick a **Line Style**, then click lines:
- **Drafting** takes the style (a region's boundary line).
- **A duct plan's background line** (a wall, a grid line) takes it on this sheet only.
- **&lt;Invisible lines&gt;** hides a background line on this sheet.
- **&lt;By Category&gt;** puts it back as it was.

A restyled background line prints and goes out in the DXF as drafting does. The duct's own lines are not changed this way.

## Match Properties (MA)
Click the drafting to copy from, then each drafting item to give its look. That is its line style and color, and a filled region's pattern, scale and angle. **Enter** picks another to copy from.

## Pin (PN) and Unpin (UP)
Pick drafting and press **PN**. Pinned drafting is not moved, dragged, reshaped or deleted, and the MODIFY tools leave it out. Linework can still give it a line style. **UP** unpins it. With duct picked, PN and UP pin and unpin the duct, as before.

## Create Similar (CS)
Pick a drafting item and press **CS**. The tool that drew it starts with its line style and color.

## Where they are
{{ui:DRAWING › DRAFT › MODIFY}} menu · the keys LW, MA, PN, UP, CS

{{show:dw.dm.linework}}
