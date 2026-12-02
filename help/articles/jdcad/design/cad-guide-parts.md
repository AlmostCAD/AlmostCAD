---
program: jdcad
area: DESIGN
kind: guide
commands: [part.insert, part.library, mcm.insert, insert.step]
keywords: [hardware, fasteners, bolts, screws, nuts, washers, mcmaster, mcmaster-carr, part number, step download, library parts, vendor parts, buy parts, hex bolt, bearing, beam clamp, hanger parts]
related: [cad-part-insert, cad-part-library, cad-parts-hangers, cad-mcm-insert, cad-insert-step, cad-anchor, cad-bom]
order: 12
---
# Parts library and McMaster-Carr parts

You do not have to draw bolts and bearings. Place real hardware from the library, or bring in any McMaster-Carr part by its number.

## Place a part from the library
1. Click [Insert Part](cmd:part.insert) in {{ui:DESIGN › SOLID › INSERT}}.
2. Pick a family from the dropdown. Fasteners has hex cap screws, socket head cap screws, hex nuts, washers, lock washers and threaded rod. Sheet Metal Fasteners has self-drilling screws, sheet metal screws and blind rivets. Bearings & Motion has ball bearings, pillow block bearings and NEMA stepper motors. Strut and Fittings has Unistrut and B-Line channel nuts, square washers, flat plate fittings and 90° angle fittings, and Unistrut angled, Z and U fittings, all by part number. Hangers and Supports has Unistrut and B-Line beam clamps, retainer straps, rod couplings, swivel nuts and continuous concrete inserts, by part number too. Data Center has rack cabinets and raised floor panels.
3. Type in **Filter sizes (e.g. 3/8)** to narrow the list, then click a size. A drawing of the part shows beside the list.
4. Click the **Placement**: a round hole edge, a face or a sketch point. A straight edge does not work. Or pick nothing: the part goes in free, at the **POSITION** you give (X, Y, Z and **Points Along**), with the Move/Copy handle on it to drag it where you want it.
5. Set the **Length**, **Material** and **Type**. Each shows only when the part has a choice there.
6. Click **OK**.

To pick the size for you, use **Fit to Hole**. It starts on unless you turned it off last time. For a screw or rivet, AlmostCAD reads the hole and chooses the size and stock length, and the **Length** box goes away. A threaded rod placed on a beam clamp or a rod coupling takes its rod size, and a rod coupling placed on a threaded rod takes the rod's thread. It shows "Fitted:" and what it chose.

## Drag parts from the Parts Library
1. Click [Parts Library](cmd:part.library) in {{ui:DESIGN › SOLID › INSERT}}. The parts show as pictures in folders.
2. Drag a part onto a round hole edge, a face or a sketch point. A hole edge or face it would go on lights up. Let go.
3. A cap screw or rivet dropped on a hole edge or a hole's wall picks the size that fits the hole, as Fit to Hole does. Other screws get a length that reaches through.
4. Each part you drop is its own step: {{key:Ctrl+Z}} takes it back. Click **Close** when you are done.

## Add the washers and nut
A cap screw can bring its hardware. Open **FASTENER STACK** and pick:
- **Under Head:** None, Flat Washer (SAE) or Flat Washer (USS).
- **Nut:** None, Hex Nut or Jam Nut.
- **Under Nut** and **Lock Washer**. They show once you pick a nut.

## Make it follow the part
Turn on **Anchor to Part**. The screw then moves when the part it is in moves. See [Move/Copy and anchors](help:cad-guide-move-copy).

## Bring in a McMaster-Carr part
1. Click [Insert McMaster-Carr Part](cmd:mcm.insert).
2. Type the **Part Number**, such as 91251A540. You can also paste the page address or a file name that has the number.
3. Click **Open on McMaster-Carr**. Your web browser opens McMaster's page for that part.
4. On that page, download the **3-D STEP** file.
5. AlmostCAD watches your Downloads folder. When a .step file (or a .zip with one in it) with the number in its name shows up, it says "Got it:". While it waits, it says "Waiting for the 3-D STEP of ...".
6. Click the **Placement** (a round hole edge, a face or a sketch point), or pick nothing to put the part in free at its **POSITION**, then click **OK**.

If you downloaded the wrong part, AlmostCAD says "This file is X, not Y: download the 3-D STEP of Y, or type X back".

In the web version AlmostCAD cannot watch your Downloads folder. Click **Choose File...** and pick the downloaded file.

## What you get
- The part is named by its number in the timeline.
- It is counted in the [Bill of Materials](cmd:bom).
- It can be anchored to the part under it.

## Other STEP files
For parts from anywhere else, use [Insert STEP](cmd:insert.step). It reads the file in its own units. Move it into place with [Move/Copy](cmd:move).
