---
program: jdcad
area: DESIGN
kind: command
commands: [mcm.insert]
keywords: [mcmaster, mcmaster carr, part number, vendor part, step download, buy part, catalog part, 91251a540]
related: [cad-part-insert, cad-insert-step, cad-bom, cad-guide-parts]
order: 96
---
# Insert McMaster-Carr Part

Insert McMaster-Carr Part puts a McMaster-Carr part in the design by its part number. Your web browser opens the part's page, you download the 3D STEP there, and AlmostCAD places it for you.

## How to use it
1. Click **Insert McMaster-Carr Part**.
2. Type the **Part Number**, like 91251A540. You can also paste the page address or a file name that has the number in it.
3. Click **Open on McMaster-Carr**. Your browser opens the part's page.
4. On that page, download the **3-D STEP** file.
5. AlmostCAD watches your Downloads folder for a .step file (or a .zip with one in it) that has the number in its name. It says "Waiting for the 3-D STEP of ..." and then "Got it: ...".
6. Click the **Placement**: a hole edge, a face or a sketch point. Or leave it empty to put the part in free: it goes in at the origin, and a **POSITION** group (**X**, **Y**, **Z** and **Points Along**) and the [Move/Copy](cmd:move) handle on the part let you put it where it belongs. Set the rest (below) and click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Part Number | The McMaster-Carr number. |
| Open on McMaster-Carr | Opens the part's page in your browser. |
| Choose File... | Pick the downloaded file yourself. |
| Description | What the part is. |
| Placement | Where it goes. Leave it empty and the part goes in free. |
| X, Y, Z, Points Along | Where a free part goes and which way its axis points. Shown only with the Placement empty. |
| Flip Direction, Rotation, Offset | Turn it around, spin it or slide it along. |
| Anchor to Part | Ties it to the body under it. Not shown for a free part. |

## Tips
- If the file is not in Downloads yet, AlmostCAD says so and keeps waiting.
- If you download the wrong part, AlmostCAD says "This file is X, not Y: download the 3-D STEP of Y, or type X back".
- In the web version, use **Choose File...** because it cannot watch your Downloads folder.
- A free part moves like any other body: use [Move/Copy](cmd:move) afterward.
- The part is named by its number in the timeline and is counted in the [Bill of Materials](cmd:bom).

## Where it is
{{ui:DESIGN › SOLID › INSERT}}

{{show:mcm.insert}}
