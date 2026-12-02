---
program: takeoff
area: REVIEW
kind: command
commands: [edit]
keywords: [change value, fix row, correct, rename, change size, change cfm, leave out, omit, remove false row, f2, use the reading]
related: [tk-accept, tk-next, tk-guide-review, tk-guide-duct-runs, tk-guide-lists, tk-guide-glyphs]
order: 50
---
# Edit…

Changes what was read for the picked row, or leaves the row out of the takeoff.

## How to use it
1. Pick the row.
2. Click **Edit…** or press {{key:F2}}. The **Edit a Row** window opens.
3. Change the values. If the row is marked to check, the reason is at the top.
4. Click **Save**. The row is marked as edited by you.

## What you can change
| Row | Values |
| --- | --- |
| Schedule row | Every cell of the schedule |
| Air device | Type, CFM, Room, VAV box |
| Duct run | System, Sizes |
| VAV box | Max CFM, Min CFM, Inlet |
| Room | Number, Name |
| Character | Character |
| Damper or access mark, legend symbol | Nothing to change. You can leave it out. |

Sizes are written 12x10, 10Ø or 24x12 FO. A duct run takes one size, or one for each change along it, as 12x10 > 10x8.

## Buttons
- **Save** keeps your changes.
- **Use the Reading** goes back to what the engine read. It is shown once you changed the row.
- **Forget It** takes a character out of the glyph library.
- **Cancel** closes the window.

## Leave it out
Tick **Leave it out of the takeoff (not really there, or not new work)**. The row is marked – and is not counted or sent.

## Tips
- A value that cannot be right is refused with a message that says why.
- A value you did not touch is not checked again.
- Under a box, "Read: …" is what the engine read.
- You can also right-click a row and choose Edit….

## Where it is
{{ui:REVIEW}} · key {{key:F2}} · right-click list on a row

{{show:edit}}
