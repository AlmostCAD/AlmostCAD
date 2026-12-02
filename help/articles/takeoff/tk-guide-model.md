---
program: takeoff
area: READ
kind: guide
commands: [open]
keywords: [ifc, ifc 4.3, revit width height diameter, revit parameters, ifc4x3, facility part, tunnel, road, railway, bridge, revit, rvt, building model, bim, model takeoff, open revit file, ifc takeoff, duct from model, top view, plan view, drawing of the level, plenum return, open to the plenum, long flex, flex length, tee legs, takeoff short of main, revit duct size, real size, duct at an angle, angled duct, turned duct, sloped duct, round duct came in square, flat oval, box only, connectors]
related: [tk-open, tk-guide-send, cad-takeoff-opentakeoff]
order: 12
---
# A building model instead of a set

AlmostTakeoff also opens a building model: an IFC file (.ifc) or a Revit file (.rvt). A model already has its duct in 3D, so nothing has to be read off a sheet or checked row by row.

## Open the model
1. Click {{ui:READ › Open Drawing Set…}} (or drop the file on the page) and pick the .ifc or .rvt file.
2. Wait while the box says what it is doing ("Reading the Revit (.rvt) file…", "Reading the duct in the model…").
3. The **Building Model** window lists each level that has duct, with its duct lines, air devices, VAV boxes and units. For a Revit file, its first line also says how many ducts came in at their Revit size, for example "(8 of 9 ducts at their Revit size, 1 from its box only)". See **Ducts from an .rvt model at their real size** below.
4. Under the list, the first level with duct is drawn from above: each duct line at its width in its system's color (supply, return, exhaust), the boxes, units and air devices, and each runout and flex as a thin dashed line. Click another level's row to draw that level. Point at a piece to see its name and size, for example "SA-3 24x12", "SA-4 12Ø" or "RA-1 30x14 FO".

## Send a level on
- **To AlmostCAD** opens that level in AlmostCAD's TAKEOFF workspace. It builds the duct in 3D and runs its checks there.
- **To AlmostCAM** makes an AlmostCAM job of its duct.
- **CSV** saves a list of the duct (piece by piece with lengths and heights), air devices, boxes and units.

## How it is put together
- Couplings, elbows and transitions carry a duct line on. At a tee the line carries on straight and the other way is a branch. A takeoff fitting on a duct's side makes a branch off that duct, starting on the duct's side.
- A tee whose three ends are one size, fed from a VAV box or a unit on its stem, splits both ways: the line from the box ends in the tee and the two others start from it.
- A short round duct from a duct to one air device becomes that device's runout. Its hard duct goes as far as the model draws it, and the flex goes from there to the device.
- An air device is found by its face, such as 24x24, not by the bigger box a Revit (.rvt) family takes up. A duct whose end is right over a device's face drops to it; a runout reaches its device by its flex.
- A return or exhaust grille that no duct reaches is open to the ceiling plenum. AlmostCAD's TAKEOFF does not call it unconnected.
- A line ends at a VAV box's inlet or outlet, at a unit, in a tee, or with a cap.
- The takeoff's ceiling is where most of the air devices' faces are. Its structure is just over the highest duct, unit or fitting on the level, and never above the level over it.

## Ducts from an .rvt model at their real size
A Revit (.rvt) file is read without Revit. The Revit reader keeps each duct as the box Revit keeps for it, square to the building. That box is the duct only when the duct runs square to the building: a duct at an angle in plan, or sloped, sits inside a bigger box, and a round duct's box is square. So AlmostTakeoff puts each duct back together from what Revit says about it:
- **Its line** runs between its two connectors, where the file places them. A connector joined to a fitting, an air device or a unit is placed where that one's connector is. One placed connector is enough: the duct's other end is as far past the middle of its box. A duct square to the building with no connector placed runs along its length, when the file gives it.
- **Its size** is the one whose duct, run along that line, fills the box the .rvt file keeps. Square to the building, that is the box's two sides across.
- **Its shape** is round, flat oval or rectangular, as the .rvt file says its type is. A round duct comes in round at its diameter, a flat oval one as wide and as deep as it is.
- **Its size, when the file has the numbers the .rvt file saved for it,** is Revit's own Width and Height (a round duct's Diameter), not one worked out from the box. The file does not say which saved number is which, so AlmostTakeoff learns that from the ducts it has already put back together from their connectors: a number is the Width when it matches that width on every such duct that has it, and on at least two of them. The Height is found the same way, and sizes are taken only when both are found; a round duct's Diameter is found on its own. The window's notes say how many ducts took their size this way, for example "Sizes read from Revit's own Width, Height and Diameter on 9 ducts." Where nothing can be learned, the sizes are worked out as above. A duct that has its size but no line still runs along its longest side, and one square to the building with a size and no length is placed by its size.

A duct whose file places neither of its connectors, and gives no length or size for it, comes in from its box, as before: right only for a duct square to the building. The window's notes say how many, and name the duct lines they are in, for example "1 duct came in from its box only (SA-1): the file places neither of its connectors and gives no length or size for it. A box is right only for a duct square to the building: check its size and which way it runs." When more than one level has such notes, each starts with its level's name.

Fittings come in as boxes from a Revit (.rvt) file: they only join the duct lines, and AlmostCAD puts in fittings of its own from the duct. The window's notes say so.

A duct whose type's shape the file does not give, and whose box is square across, comes in round when the fittings on it are round ones.

**To AlmostCAD** and **To AlmostCAM** send the duct at those sizes, and **CSV** lists it so. How much a Revit (.rvt) file gives depends on its Revit version: a Revit 2025 file gives the most.

## Good to know
- IFC 2x3, IFC 4 and IFC 4.3 models open. The window says which, for example "Read from the IFC model (IFC 4.3)".
- In an IFC 4.3 model of a road, a railway, a bridge, a harbour or another facility, each part that holds duct (a tunnel's ventilation level, say) is a level, named with its kind, for example "Tunnel Ventilation (facility part)". A facility that holds its duct itself is one level.
- A Revit file is read without Revit. Revit 2023 to 2025 files read best; 2026 and 2027 are tried. Its ducts come in at their real size where the file places their connectors (see **Ducts from an .rvt model at their real size** above), so a short piece wider than it is long, such as a tee's leg, comes in the right way too.
- A duct going straight up or down, such as a unit's supply rising into its main, comes in at one spot and its height is its middle. In a room with no ceiling, AlmostCAD may say it hangs below the ceiling.
- CFM comes in only when the model has it. A Revit (.rvt) file read directly has none.
- For the best result from Revit, export IFC from Revit and open the .ifc.
- AlmostCAD's TAKEOFF also opens these files itself: {{ui:TAKEOFF › SHEETS › TAKEOFF}} › **Open Takeoff…**.
