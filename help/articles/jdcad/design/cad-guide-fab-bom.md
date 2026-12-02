---
program: jdcad
area: DESIGN
kind: guide
commands: [fab.check, bom, fab.package]
keywords: [bill of materials, parts list, cut list, fab check, design check, shop package, plasma dxf, release to shop, check the design, job folder, hardware list, weights]
related: [cad-fab-check, cad-bom, cad-fab-package, cad-material, cad-prefs]
order: 15
---
# Fab Check and the bill of materials

Before a design goes to the shop, check it and make the lists. This guide shows how.

## 1. Set the materials
1. Set the [Physical Material](cmd:material) on every body. The weights and the MATERIAL column come from it.

## 2. Run Fab Check
1. Click [Fab Check](cmd:fab.check) in {{ui:DESIGN › SOLID › INSPECT}}. The FAB CHECK window opens.
2. Read the list. Each line has an icon that says if it is an error, a warning or a note. The **Check** column names the problem and the **What to fix** column says what to change. Click a line to see why it matters.
3. Fix the design, then click **Re-check**.
4. Keep going until the errors are gone.

It checks sheet metal (flanges, hems, holes near bends and edges, bend relief and radius), bolts (length, thread, Tek screws, rivets, AISC hole spacing), parts that run into each other, and members longer than stock.

To check your own machines, enter them on the **Shop Machines** page of Preferences. Click **Shop Machines...** in the window to go there. Until you do, the press brake die is estimated from the thickness (8 times it up to 1/2 inch, 10 times above) and the machine checks do not run.

> Warning: The numbers in the checks are neutral published figures and some are marked "verify". They are a guide, not your shop's rules.

## 3. Read the bill of materials
1. Click [Bill of Materials](cmd:bom).
2. Read the list: **Item**, **Qty**, **Description**, **Detail**, **Material**, **Wt ea (lb)** and **Total (lb)**.
3. It is grouped as framing, duct, sheet metal, hardware and other bodies.
4. Click a row to select those bodies in the model.
5. Click **Export CSV...** for a spreadsheet, or **Print / PDF...** for paper.

If it is empty, AlmostCAD says "Nothing to list yet - model some parts, frames, duct or hardware first".

## 4. Make the shop package
1. Click [Fab Package](cmd:fab.package) in the menu under **EXPORT**, or the **Fab Package...** button in Fab Check.
2. If there are errors, AlmostCAD asks "Make the package anyway?" Pick **Make Package**, **Show Fab Check** or **Cancel**.
3. Pick where to put it. A folder named "<Design> - Fab Package" is made. If one is there already, a "(2)" folder is made and the old one is left alone.

The folder holds:
- Plasma DXF files of every sheet metal part and plate.
- The bill of materials, as .csv and .pdf.
- A cut list, as .csv and .pdf, when there are frame members or plates.
- The drawings, as .pdf files.
- The design, as a .step file.
- The duct job, as a .json file for AlmostCAM.
- The Fab Check report, as a .pdf.

In the web version you get one zip instead of a folder.

## About the cut list
The cut list for frame members comes from the STEEL tab. It is written into the Fab Package when there are frame members or plates. It has its own page in the STEEL articles.

> Shop tip: Run Fab Check, fix, and re-check before you make the package. A package with errors in it goes to the shop with the errors.
