---
program: jdcad
area: DRAWING
kind: command
commands: [dw.ductMatch]
keywords: [match properties, match type properties, ma, matchprop, copy size, copy height, copy system, same size as, make it like that one, match duct, bottom of duct, top of duct, whole line]
related: [cad-dw-selectallinstances, cad-guide-modify-duct-on-sheet, cad-guide-fix-duct-on-sheet]
order: 41
---
# Match Properties (Duct)

Gives one duct piece's size, height and system to other pieces on a shop drawing's duct plan, one click each. Its keys are MA.

## How to use it
1. Open a design with its takeoff, then a shop drawing sheet with a duct plan.
2. Click **Match Properties (Duct)**, or type **MA**. The **MATCH PROPERTIES** window opens.
3. Click the duct piece to match. It is outlined in orange, and the window says what it gives, for example "Matching SA-1: 16×12, B=10'-11", Supply." When one piece is picked as you start, that piece is the one to match. A whole duct line (picked with Tab) gives what its first straight has.
4. Click each piece to change. Each takes what is ticked in the window. The piece under the pointer is outlined in blue, and a note says what it took. Nothing stays picked.
5. Press **Esc** to click another piece to match. Press **Esc** again, or click **Done**, to end.

## The window
| Box | Does |
| --- | --- |
| **Size** | The piece takes the size. |
| **Height** | The piece takes the height. |
| **Height by** | **Bottom**, **Middle** or **Top**: which part lines up with the piece you match. It shows when Height is ticked. |
| **System** | The piece's duct line takes the system. |
| **Whole Line** | The whole duct line of the piece you click changes, not just that piece. With Size ticked, every straight of that line takes the one size. |

Size, Height and System start ticked, with Height by **Bottom**. The window keeps your choices until you close AlmostCAD.

## Good to know
- A fitting takes the size and height on its ducts: an elbow on both its legs, and a transition or an offset on the duct after it. A tee follows the ducts on it: click a duct beside it, or tick Whole Line.
- The system belongs to the whole duct line. A line that changes system is renamed for it, as in TAKEOFF: "RA-2 is SA-4 now (Supply's name)".
- A height set this way stays, as a height typed in PROPERTIES does.
- Each click is one step in Undo. TAKEOFF, the labels and the piece numbers follow.
- A change the takeoff refuses is refused here too, with the reason. A pinned piece is refused until you unpin it. A piece that has it all already says "it is that already", and no Undo step is made.
- Only the pieces of duct lines match. A click on an air device, a box or a unit says "Click a duct piece on a duct plan".
- With nothing ticked, a click says "Tick Size, Height or System to match".
- It is grey until a design with its takeoff is open.
- MA is the drafting's Match Properties instead when something you drew with the DRAFT tab's tools is picked, or on the DRAFT tab with no duct picked.

## Where it is
{{ui:DRAWING › DUCT › MODIFY}} (in the group's menu), the keys MA, and a piece's right-click menu on the plan

{{show:dw.ductMatch}}
