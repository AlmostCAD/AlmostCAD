---
program: jdcad
area: TAKEOFF
kind: guide
commands: [takeoff.jductcam, takeoff.design, takeoff.csv, takeoff.ifc, takeoff.save]
keywords: [send to cam, send to jductcam, send to design, shop drawings, cut list, make job, patterns, takeoff list, excel, csv, save takeoff json, export, bill of materials, ifc, clash]
related: [cad-takeoff-jductcam, cad-guide-duct-labels, cad-takeoff-design, cad-takeoff-csv, cad-takeoff-ifc, cad-takeoff-save, cad-guide-takeoff-build, cam-getting-started, tk-guide-send]
order: 160
---
# Send to AlmostCAM or Design, Save Takeoff, the takeoff list and IFC

When the takeoff is built and fixed, you can send it on, keep it, or list it. All of these are in {{ui:TAKEOFF › BUILD › SEND}}. They work on what is built, so build first.

## Send the fittings to AlmostCAM
1. Click [Build All](cmd:takeoff.all) and wait. Check the problems. See [Checks and problems](help:cad-guide-takeoff-checks).
2. Click [Send to AlmostCAM](cmd:takeoff.jductcam).
3. AlmostCAM starts if it is not running. A message says "Sending to AlmostCAM…".
4. When it is done, the message says, for example: Sent to AlmostCAM as job "Sample Set M-101": 38 of 40 pieces read, 2 to look at there.
5. Go to AlmostCAM. Look at the pieces it marks, then generate the job. See [AlmostCAM first steps](help:cam-getting-started).

What goes: the duct fittings of everything built, as you edited them. Offsets go with their rise. Deleted pieces do not go. Diffusers, grilles and boxes go as purchased items that are not cut. Each item has its scope tags. See the SCOPE section in [The PROPERTIES panel](help:cad-guide-takeoff-properties).

When the design has a shop drawing, its piece numbers go too. Each numbered piece goes as its own item: its piece is its number on the sheet and its drawing is the sheet's drawing number, for example SD-101-12 ST. See [Duct labels](help:cad-guide-duct-labels).

Straight duct is cut at the joint length the shop drawing shows. A short piece left over shares the last full joint: two even pieces instead of a long one and a stub.

Messages:
- "Nothing built yet: build the takeoff first (BUILD > Build All)". Build first.
- "Nothing to cut: no duct built". Only boxes or devices are built.
- "AlmostCAM did not take it (...): save the job to import it there". A Save window opens. Save the job (.json). In AlmostCAM, use {{ui:FILE › IMPORT}}.

## Send the duct to DESIGN
[Send to Design](cmd:takeoff.design) makes the duct of the takeoff into DESIGN's own duct fittings, where TAKEOFF has them: a component for each duct line and a body for each fitting. Use it for shop drawings, flat patterns and the parts list. Pick some duct lines first to send just those. Sending again updates what was sent. See [Send to Design](help:cad-takeoff-design).

## Save the takeoff
1. Click [Save Takeoff…](cmd:takeoff.save).
2. Pick where to save. The name starts as "<takeoff name> takeoff.json".
3. The message says "Takeoff saved".

Use it to keep a version, or to hand the takeoff to someone. [Open Takeoff…](cmd:takeoff.openTakeoff) opens it again with your heights and fittings. It also keeps what the engine first read, for [Engine Corrections](help:cad-guide-takeoff-corrections).

## Export the takeoff list
1. Build All first. Only what is built goes in.
2. Click [Export Takeoff List…](cmd:takeoff.csv).
3. Pick where to save. The name starts as "<takeoff name> takeoff list.csv".
4. Open it in Excel.

The first part has one row for each item, with the columns Item, What, System, Size, Length, CFM, Problems, Drawing, Floor, Change order, User 1 and User 2. After that come the totals in groups: Duct, Fittings, Flex and runouts, Air devices, VAV boxes and Units.

## Export IFC for clash checks
1. Build All first. Only what is built goes in.
2. Click [Export IFC…](cmd:takeoff.ifc). The **EXPORT IFC** window opens.
3. Pick the length unit, the level and its elevation, where the plan lands in the project, and what goes.
4. Click **Export** and pick where to save. The name starts as "<takeoff name>.ifc".

Each piece goes as the shop makes it, with its true shape, in its system and on its level, for clash checks with the other trades' models. See [Export IFC…](help:cad-takeoff-ifc).

## Tips
- The web version has no AlmostCAM, so it has no Send to AlmostCAM. It has Send to Design.
- To go from AlmostTakeoff straight to AlmostCAM without editing, see [Sending from AlmostTakeoff](help:tk-guide-send).
