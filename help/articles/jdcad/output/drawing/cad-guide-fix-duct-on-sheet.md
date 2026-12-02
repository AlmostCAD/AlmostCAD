---
program: jdcad
area: DRAWING
kind: guide
commands: [dw.ductSplit, dw.ductAccessory, dw.delete]
keywords: [fix duct on the sheet, pick duct, select duct, duct plan, tab, ctrl click, box select, window, crossing, properties on the sheet, change size, change height, top of duct, bottom of duct, split here, damper here, add damper, volume damper, rotate 90, delete duct, de, sl, retype size label, retype t= b=, retype length, edit duct from label, change type, cap end, make it a tap, make it a tee]
related: [cad-guide-draw-duct-on-sheet, cad-guide-modify-duct-on-sheet, cad-guide-duct-labels, cad-guide-shop-drawings-takeoff, cad-dw-ductsplit, cad-dw-ductaccessory, cad-dv-plan, cad-dw-crop]
order: 4
---
# Fix duct on the sheet

A duct plan on a shop drawing is a live view of the takeoff. You can pick a piece of duct right on the sheet and change it there. The takeoff changes with it. TAKEOFF, the labels, the piece numbers and what AlmostCAM is sent all follow.

The design needs its takeoff. Only the part of the plan the sheet shows can be picked.

## Point at a piece
- Move the pointer over a piece of duct on the plan. It lights up blue.
- After a moment a tooltip says what it is: its number on this sheet, its line and kind, its size, its length, and T= and B=.
- The hint at the top says what a click picks.
- A label, a note or a dimension on top of the duct gets the pointer instead. Point at the duct beside it.

Pointing at a duct label lights the piece it names.

## Pick it
- **Click** a piece to pick it. The **PROPERTIES** panel opens on the sheet. It is the same panel TAKEOFF has.
- **Tab** steps from a piece of duct to its whole duct line, then to the line with everything that hangs on it, then back. On an air device or a box, Tab steps between the piece and the whole device. **Shift+Tab** steps back. Press Tab with the pointer still over the piece, then click.
- **Ctrl+click** or **Shift+click** adds a piece to what is picked, or takes it away.
- **Drag a box** on the plan to pick several. Drag left to right to pick what is whole inside the box. Drag right to left to pick everything the box touches. Hold Ctrl or Shift to add to what is picked.
- **Esc** lets go of what is picked.

## Pick the plan itself
- Click the plan where there is no duct to pick the plan view. Once it is picked, a drag moves it on the paper. To drag a box over the duct again, press Esc first.
- Double-click the plan where there is no duct to change its scale, background and labels. Double-clicking a piece opens its PROPERTIES.

## Change it in PROPERTIES
PROPERTIES shows the rows TAKEOFF shows: size, length, bottom and top, wall, system, type and more. Type a new value and press Enter.

**Duct Fitting**, **Add Branch**, **Extend**, **Flex Duct** and the other tools that draw duct work on the sheet: see [Draw duct on the sheet](help:cad-guide-draw-duct-on-sheet). **Split** and **Add Accessory** work on the sheet too: click the duct where it goes.

**Move**, **Rotate** and the other MODIFY tools work on the sheet too: see [Move and change duct on the sheet](help:cad-guide-modify-duct-on-sheet).

## Right-click a piece
The right-click menu picks the piece and gives the fixes that fit it. Not every item shows for every piece:

| Item | What it does |
| --- | --- |
| Properties | Opens PROPERTIES. |
| Select Line | Picks the whole duct line the piece is on. |
| Change Type | Another type for an elbow, a transition, an offset, a tap, a tee or an end cap, when it has more than one. |
| Split Here | Splits the straight where you right-clicked. You can then change the size or height at that joint. |
| Add Volume Damper Here | Puts a volume damper in the straight where you right-clicked. |
| Add Accessory Here | Puts another accessory there, from the ones that duct shape takes. |
| Cap End, Meets Existing Duct, Runs On to Another Sheet, Grille on End | On a straight at the end of its line. Cap End shows when that end is open. |
| Change End | On an end of a line (a cap, a riser, a drop): what it is instead. |
| Make It a Tap, Make It a Tee | Turns a tee into a tap, or a tap into a tee. |
| Flex Back, Take Runout Off, Flip to Other Side | For an air device's flex, its runout, or a grille on the side of its duct. |
| Rotate 90°, Rotate 90° Clockwise | Turns an air device, a VAV box or a unit on its spot. |
| Disconnect | Shows when it is connected. Parts it from what it is connected to. Nothing is deleted. |
| Delete | Deletes it from the takeoff. |

The items that draw from it, such as **Draw Duct from Here**, **Fill Between Two Ends**, **Add Branch Here** and **Copy**, come just before Delete: see [Draw duct on the sheet](help:cad-guide-draw-duct-on-sheet). After Delete come the plan's own items under a Duct plan heading, such as **Crop Duct Plan** and **Renumber Pieces**.

## Delete it
Press **Delete**, or type **DE**. The picked pieces are deleted from the takeoff.

If the plan view itself is picked, Delete takes the whole plan off the sheet. Undo brings it back.

## Change it from its label
Double-click a label and type a new value. The duct itself changes:

- **A size label** (24x14, 10ø): type another size. The stretch of the line the label names takes it, from one change of size to the next.
- **T= or B=**: type another height. The stretch of the line with that size and height moves up or down to it. It keeps that height from then on, as a height typed in PROPERTIES does. When you type both, B= wins and T= follows the duct's depth.
- **A length** (48"): type another length. This works for a straight made in one piece, or for the last piece of a longer straight. The duct after it moves along. A last piece can be no longer than a joint, and a full joint keeps the joint length; change the whole straight's length in PROPERTIES. A fitting's length is set in PROPERTIES too.
- **A piece number** beside its length: the PIECE NUMBER window has a **Length** box too.

The label then says the takeoff's words again. Words that are not a size, a height or a length, such as "16x12 EXISTING", stay on the label as you typed them. The duct does not change.

## Typed keys
Type the two letters one right after the other:

| Keys | Does |
| --- | --- |
| DE | Delete |
| SL | Split Duct: click a straight where it splits |

The tools that draw duct have keys too (DT, DF, DA, FD, AT, ME, F2E): see [Draw duct on the sheet](help:cad-guide-draw-duct-on-sheet). So do the MODIFY tools (MV, CO, RO, MM, DM, AL, OF, AR, TR, CS, PN, UP, MA, SA): see [Move and change duct on the sheet](help:cad-guide-modify-duct-on-sheet).

## Good to know
- Every change is one step in Undo, in TAKEOFF and on the sheet.
- What you pick on the sheet is picked in TAKEOFF too, and the other way round.
- A change you make here is the same change TAKEOFF makes. The fitting checks are the same, and a change they refuse is refused here too, with the reason.

## Where it is
The duct plan on any shop drawing sheet, and {{ui:DRAWING › DRAWING › MODIFY}} (in the group's menu) for Split Duct and Add Accessory.
