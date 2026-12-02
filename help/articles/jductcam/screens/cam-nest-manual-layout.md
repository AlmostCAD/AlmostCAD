---
program: jductcam
area: Nest
kind: guide
commands: []
keywords: [move part, manual nest, drag, re-nest auto, separation line, drop, clearance, part gap, margin, off the sheet, closer than, hand nest, overlap, coil edge, hold-off, rotate, nudge]
related: [cam-nest-tools, cam-nesting, cam-troubleshoot-nest, cam-cut-order]
order: 42
summary: Move pieces by hand, drag the separation cut, and what the program checks when you let go.
---
# Moving pieces on the sheet

The auto-nest is usually what you want. When it is not, you can place pieces yourself.

## Steps: move a piece

1. On the Nest tab, pick the **MOVE** tool.
2. Drag a part. It moves in 1/16" steps. Drag a selection to move all of it.
3. Let go. The engine re-checks the whole sheet and writes new cut programs from your layout.
4. Look at the information line. If a rule is broken, the line shows a warning with the reason. The cut programs do not change until the layout is valid again, so move the part, press UNDO, or press RE-NEST AUTO.

You can also select parts and use the arrow keys, ROTATE 90°, MIRROR, ALIGN LEFT, ALIGN TOP or SEND TO. You can move a part to another sheet.

## What is checked when you drop

- The part starts inside the start margin of the sheet.
- It stays inside the coil width, less the coil side hold-off.
- It stays inside the table length.
- Two parts keep the part gap between their real outlines.
- A sheet is one gauge and one material. A part cannot go on a sheet of a different gauge or material.

A rule that fails is reported by piece name, with how far to move. The messages read like these:

- "… starts … off the start of the sheet - parts stay 1/2" in from the start of the sheet; move it … right"
- "… hangs … past the 60" coil edge - … move it … back from that edge"
- "… runs … past the end of the 118" table; move it … left"
- "… is …" long, longer than the 118" table wherever it sits; turn it or cut it shorter"
- "… and … overlap - parts need 0.25" between them; move one clear of the other"
- "… and … are only …" apart - parts need 0.25" between them; move one … further away"
- "sheet 2 would mix 24 ga … and 22 ga … - a sheet is cut off one coil, so every piece on it must be one gauge and one material"

The numbers in the messages are the ones in Shop Standards. If you cut right to the mill edge, set **Coil side hold-off** to 0 in the NESTING & MACHINE group.

## Steps: leave extra drop

1. Pick the **SEP CUT** tool. On a sheet machine with a shear cut it is called SHEAR CUT. On a fixed sheet it is off.
2. Drag the red line to the right.
3. Let go.

The line cannot go left of the rightmost part plus the separation gap in Shop Standards.

## Steps: go back to the auto-nest

Press **RE-NEST AUTO**. It shows only while a hand layout is in effect. It also clears your dimensions and sketch marks.

## When your layout is dropped

Your layout belongs to the items as they were. If you change the items (sizes, quantity, add or remove one, the construction, connectors, lock, gauge or fitting), the machine, the stock, a remnant or the oversize method, the layout is dropped and the job nests itself again.

## Tips

- With a hand layout the cut order follows the layout, not the CUT ORDER list. See [The cut order](help:cam-cut-order).
- The cut program is rebuilt from your layout, so you can read the result on the Cut Programs tab.
