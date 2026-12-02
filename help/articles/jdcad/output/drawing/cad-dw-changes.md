---
program: jdcad
area: DRAWING
kind: command
commands: [dw.changes]
keywords: [changes from contract, changes from the contract drawings, deviations, deviation list, submittal letter, rfi, what changed, resized, rerouted, added duct, duct taken out, damper added, moved, contract drawings, design drawings, engine reading, reading fix]
related: [cad-dw-changestable, cad-dw-check, cad-takeoff-corrections, cad-guide-fix-duct-on-sheet]
order: 77
---
# Changes from Contract

Lists every change from the contract drawings in the **CHANGES FROM CONTRACT DRAWINGS** panel over the sheet, for your submittal letter or an RFI. It compares the takeoff as it is now with what AlmostTakeoff read off the contract drawings. A row takes you to its spot, and you can type why it changed.

The list reads the design's takeoff: open it in TAKEOFF first. Until then the button is grey.

## How to use it
1. Click **Changes from Contract**. The panel opens with the list.
2. The line over the list gives the count, like "5 changes · 1 reading fix left out". With nothing listed at all it says "No changes from the contract drawings". With only reading fixes, the CHANGES list says "None" and why.
3. Click a row. The sheet it is on opens, zoomed to the spot, and its duct, box or air device is picked, so TAKEOFF's PROPERTIES shows it. A duct or device taken out shows the spot where it was. A row whose spot is on no duct plan of the drawing only says so.
4. Under the list are the row's words. A change has a **Reason** box: type why it changed, up to 160 characters, and press Enter. The reason goes after the row in the list, in the table and in the copied list. Clear the box to take the reason off.
5. **Not a Change** moves a row to the reading fixes. **It Is a Change** moves a reading fix back into the list.
6. **Copy List** copies the numbered changes with their reasons, under the title CHANGES FROM THE CONTRACT DRAWINGS, ready to paste into your letter. **Save CSV…** saves them as a CSV file with the columns No., Item, Change and Reason, named after the takeoff. Both are grey with no changes. **Place Table** puts them on the sheet as a table ([Changes Table](cmd:dw.changesTable)).

Each reason and each Not a Change or It Is a Change is one step in Undo, and is saved with the drawing.

## What it lists
| Group | What it looks for |
| --- | --- |
| Sizes | A duct resized from the size the drawings show |
| Routes | A duct moved, rerouted, extended or shortened, or cut in two with duct taken out between |
| Added | A duct drawn that the drawings do not show, a copy of one too |
| Taken out | A duct the drawings show that is gone |
| Dampers and accessories | A damper, door or other accessory added, taken out or moved |
| Fittings | A duct's fittings of another kind than before, like a mitered elbow in place of a radius elbow |
| Boxes | A VAV box moved, added or taken out |
| Air devices | An air device moved, added or taken out |
| Runouts, flex and collars | A device fed from another duct, its flex taken off or put on, a grille's collar moved |
| Connections | A branch tapping another duct than the drawings show |

The changes are numbered in that order, then any systems or heights you marked a change, the same as the table and the copied list. Within a group they go by name.

## Reading fixes, left out
Some edits put right what AlmostTakeoff misread. They are not changes from the drawings, so they are listed apart, under **LEFT OUT: READING FIXES**, and are not numbered:
- A duct's or an air device's system changed.
- A size set on a duct the drawing never labelled. The engine took that size from the drawn width.
- A weak, short or unsized line the engine read as duct, taken out.
- A connection made or let go by hand, other than a branch moved to another duct.
- Heights set by hand. The contract drawings give no heights, as a rule.
- A runout drawn again off the same duct.

When a row is sorted the wrong way, click it and use **Not a Change** or **It Is a Change**.

## Not a change at all
- A joint put in a straight with Split.
- A duct cut in two whose parts still run where it ran.
- A duct joined into another one, as Trim/Extend to Corner does, where both still run where they ran. If the joined line runs on farther, the row says how much it was extended.
- A duct taken out and drawn again within 6" of where it ran. The new line is compared as the one it stands for, so a new size is listed as a resize.
- Anything that moved 6" or less, or a duct that got 3" or less longer or shorter.

## Good to know
- While the panel is open, a blue delta marks each change on the sheet you are looking at. The picked one is larger. The deltas are never printed.
- While the panel is open, the list is made again by itself after you change the duct on the sheet. After work in TAKEOFF, click **Changes from Contract** again.
- With more than one sheet, a row ends with its sheet's number. A row whose spot is on no duct plan ends with "on no sheet".
- A takeoff opened before AlmostCAD kept what AlmostTakeoff read has nothing to compare with. The panel says so and offers **Open the Takeoff File…**: click **Open File…**, pick the takeoff file AlmostTakeoff wrote (.json), and it is kept with the design from then on, as one step in Undo.

## Where it is
{{ui:DRAWING › DUCT › CHECK}}

{{show:dw.changes}}
