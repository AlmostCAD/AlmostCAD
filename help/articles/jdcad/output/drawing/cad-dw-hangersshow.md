---
program: jdcad
area: DRAWING
kind: command
commands: [dw.hangersShow, dw.hangerLengths]
keywords: [show hangers, hangers on the plan, hanger plan, rod lengths, rod length, trapeze on plan, hanger layout drawing, support plan, hide hangers]
related: [cad-guide-takeoff-hangers, cad-dw-hangerschedule, cad-dv-plan, cad-drawing-edititem, cad-takeoff-layouthangers]
order: 264
---
# Show Hangers

Draws the takeoff's hangers on a shop drawing's duct plan. **Show Hangers with Rod Lengths** writes each hanger's rod length beside it too.

## How to use it
1. Lay out the hangers first: [Lay Out Hangers](cmd:dw.layoutHangers), here or in TAKEOFF.
2. Open the shop drawing sheet. To change one plan of several, click it where there is no duct to pick it.
3. Click **Show Hangers**. The duct plans picked show their hangers, or every duct plan on the sheet when none is picked.
4. Click it again to hide them.
5. For the rod lengths, open the {{ui:DRAWING › DUCT › HANGERS}} menu and click **Show Hangers with Rod Lengths**.

Each is one step in Undo. With no hangers laid out, the message is "Lay out the hangers first: DUCT > HANGERS > Lay Out Hangers (or TAKEOFF > MODIFY)".

## What the plan shows
| Hanger | Drawn as |
| --- | --- |
| Trapeze | A line across the duct, a little past its rods, dashed where the duct is over it (at Coarse detail the dashed part is left out) |
| Band | A line across the round duct |
| Straps | A small circle each side of the duct |
| Each rod | A small circle where it is |

The longest rod's length (a strap hanger's strap length) is written past the end of the trapeze, or beside a band or straps, in feet and inches, like 1'-5". The hangers follow the takeoff: lay them out again, move one or delete one, and the plan shows it.

## Pick a hanger on the sheet
- Click a hanger's line or a rod. It is picked and **PROPERTIES** shows what it is, the same as in TAKEOFF. Point at it to see its number, its line and its rods.
- Press **Delete** to delete it, or type in **Along the line** to move it.
- [Add Hanger](cmd:dw.addHanger) adds one where you click on a straight or a transition, one hanger a click. Press **Esc** to stop.

## Good to know
- The plan's [Edit](cmd:drawing.editItem) window has a **Hangers** row: **Not shown**, **Shown: a trapeze across its duct, its rods**, or **Shown, with each one's rod length**. It is grey until hangers are laid out.
- The same two commands are in the {{ui:DRAWING › DUCT › VIEW}} menu.
- The hangers print in the PDF. In the DXF the rod lengths go on their own layer, HANGERS.

## Where it is
{{ui:DRAWING › DUCT › HANGERS}}

{{show:dw.hangersShow}}
