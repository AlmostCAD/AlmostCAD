---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.ifc]
keywords: [ifc, ifc4, ifc 4.3, ifc4x3, schema, ports, connections, connected, open ends, export ifc, model coordination, clash, clash detection, coordination model, bim, ifc4, other trades, base point, shared coordinates, append]
related: [cad-guide-takeoff-send, cad-takeoff-csv, cad-takeoff-design, cad-guide-takeoff-hangers, cad-guide-duct-labels, cad-takeoff-opentakeoff, cad-takeoff-modelplacement, cad-takeoff-loadmodel, cad-guide-takeoff-coordinate]
order: 111
---
# Export IFC…

Saves what is built as an IFC model (.ifc, IFC 4 or IFC 4.3) for any program that opens IFC. Each piece goes as the shop makes it, with its true shape, so the duct can be checked for clashes against the other trades' models.

## How to use it
1. Click [Build All](cmd:takeoff.all). Only what is built goes in the file.
2. Click {{ui:TAKEOFF › BUILD › SEND › Export IFC…}}. The **EXPORT IFC** window opens.
3. Set the rows (below), then click **Export**. Pressing {{key:Enter}} in a box does the same.
4. Pick where to save. The file name starts as "<takeoff name>.ifc".
5. A message says "IFC saved" with the path, how many elements went in and, with **Connections** ticked, how many connections and open ends the file has. If a piece could not be written, the message also says how many were left out and why.

## The window
| Row | What it does |
| --- | --- |
| Length unit | **Millimeters** (most models are) or **Feet**. Other IFC programs read either. |
| Schema | **IFC 4** (the default) or **IFC 4.3**. **IFC 4** writes the schema IFC4 with the view definition ReferenceView_V1.2; **IFC 4.3** writes the schema IFC4X3_ADD2 with the view definition ReferenceView. Both write the same pieces. The table of what each IFC 4.3 entity holds is taken from buildingSMART's published pages and is marked verify: check the file in the program that will read it. |
| Connections | Ticked at first. Writes each piece's openings as ports and joins the ones that meet (see "Connections" below). |
| Base quantities | Ticked at first. Writes each duct piece's lengths, areas and weight into the file (see "Base quantities" below). |
| Level | The level the duct goes on, such as Level 2. It starts as the level of a takeoff opened from an IFC model, else the takeoff's floor tag, else Level 1. |
| Elevation | The level's floor above the project's zero. The takeoff's heights are measured from that floor. It starts as that level's height for a takeoff opened from an IFC model, else 0. |
| Move X, Move Y | How far the takeoff's plan moves in the project, along its X (east) and Y (north). |
| Move Z | How far the duct moves up, over the level's elevation. |
| Turn | How far the plan turns about its 0,0 before it moves, in degrees counter-clockwise seen from above. |
| Duct | Straight duct, risers and drops, cut at their joints. |
| Fittings | Elbows, transitions, offsets, tees, taps, caps, collars and the rest. |
| Accessories | Dampers, access doors, attenuators, coils and flex connectors. |
| Air devices | Diffusers, grilles, registers and louvers. |
| VAV boxes | VAV boxes and dual duct terminals. |
| Units | Rooftop units, air handlers, fans and fan coils. |
| Flex | The flex runouts. |
| Hangers | The rods, struts and straps, once hangers are laid out. Until then the row is grayed out and says "none laid out yet (MODIFY > HANGERS)". Once you lay them out, the next file has them. See [Hangers](help:cad-guide-takeoff-hangers). |

Untick a group's row to leave that group out of the file. A length or a turn the box cannot read is marked red, and the window stays open. If no row is ticked, a message says "Tick what goes in the file".

When the file is saved, your choices are kept with the design, so the next export lands the same way. Changing them is one step in Undo.

## What is in the file
- Each piece of straight duct between joints is its own element, the way the shop drawing cuts it. When the design has a shop drawing, each numbered piece carries its number: the sheet's drawing number and the piece number, such as SD-101/12. See [Duct labels](help:cad-guide-duct-labels).
- Every fitting, damper, VAV box, air device, unit, flex and hanger has its true shape, as TAKEOFF draws it in 3D.
- Each piece is in its system (Supply Air, Return Air, Exhaust Air, Outside Air, Transfer Air) and is colored as TAKEOFF colors it.
- Each piece has its properties: its kind and its size written the way the shop writes it (24"x14", 12"ø). Duct, fittings and accessories also have their duct line, their system, their material, their gauge and wall when they are set, and their scope tags. Straight duct has its bottom and top of duct too. Boxes, air devices, units and hangers have their own sizes.
- A duct line left out of the takeoff is left out of the file.

## Connections
With **Connections** ticked, every piece that has openings carries one port for each: a straight cut has two, an elbow, a transition and an accessory two, a cap one, a tap collar its branch end and its base, a tee one for each line that ends at it, a VAV box its inlet or inlets and its discharge, a flex its two ends, a diffuser and a wall grille on a neck their neck, and a louver its back. Two ports are joined when they belong to the same air system, are within 1/16 inch of each other and face each other. A collar's base on another line's straight puts a side port ("Tap 1") on that straight, so the tap is joined to its main. Hangers and units have no ports.

- After the file is saved, the message counts the connections and the open ends. An open end is an opening that meets nothing: the end of a duct line, a riser's top, a flex end that does not reach its neck, a tap on existing duct.
- The same piece and the same joint keep their IDs from one file to the next.
- A group you leave out of the file leaves its ports out too, so the pieces next to it show an open end there.
- What another program draws from the ports is its own to say: open the file there to see.

## Base quantities
With **Base quantities** ticked, every piece of straight duct and flex carries the standard IFC quantity set *Qto_DuctSegmentBaseQuantities*, and every fitting carries *Qto_DuctFittingBaseQuantities*. A program that reads IFC quantities lists them as the piece's lengths, areas and weight, so you can total them there without the takeoff list.

| Quantity | What it is |
| --- | --- |
| Length | Along the duct's centerline: the cut's length for straight duct, the arc of a radius elbow, the path of a transition or offset, the flex's length. |
| GrossCrossSectionArea | The cross section from the piece's size, outside of the metal. For a transition, its first end. |
| NetCrossSectionArea | The metal only: the cross section minus the inside of the metal. Needs the gauge. |
| OuterSurfaceArea | The metal's outside surface, with no liner and not counting the ends: the distance around the size times the length. For a transition, offset or mitered elbow, the sides of the shape as drawn. |
| GrossWeight | The metal's outer surface times the gauge's pounds per square foot (for galvanized, your gauge weights from Hanger Tables…; other metals by their thickness and density), written in kilograms. Needs the gauge. |

- Lengths use the file's length unit. Areas are in square meters and weights in kilograms, whichever length unit the file uses.
- The gauge is the one set on the duct line or fitting in {{ui:PROPERTIES › FABRICATION}} (Gauge). With no gauge set, the file has no net area and no weight for that piece: nothing is guessed.
- A quantity the takeoff has no number for is left out. Taps, tap collars, access doors and flex connectors have their length and cross section, but no surface or weight. Tees, crosses, end caps and rain caps have their cross section only, since the takeoff gives them no length. Dampers, attenuators, coils, boxes, air devices, units and hangers have no quantities.
- Flex has its length and round cross section only, since it is not sheet metal.

## In another program
- Add the file to the other models in your clash-check or coordination program. If it keeps its models in a shared folder, put the file there beside them.
- If the other models sit on a project base point, set **Elevation**, **Move X**, **Move Y**, **Move Z** and **Turn** so the duct lands on it. It is the same placement as [Model Placement…](cmd:takeoff.modelPlacement): load the other trades' models into TAKEOFF ([Load Model…](cmd:takeoff.loadModel)) to see that they line up, and check the duct against them there first ([Clash Check…](cmd:takeoff.clashCheck)).
- After changes, export again over the same file. Each piece keeps its ID from one file to the next, so the coordination tools see it as the same piece.

## Good to know
- "Nothing built yet: build the takeoff first (BUILD > Build All)" means nothing is built. Build first.
- "Nothing to export: none of what goes is built" means the rows you ticked have nothing built. Tick more rows, or build more.
- "Export failed" gives the reason the file could not be written.
- [Open Takeoff…](cmd:takeoff.openTakeoff) opens an IFC model too, and builds its duct.

## With AI control
An AI app connected through AI control can write the file too, with the same choices for that one file: base quantities on or off, the schema (IFC4 or IFC4X3_ADD2) and the connections on or off. The answer gives the number of ports, connections and open ends. See [AI control](help:suite-ai-control).

## Where it is
{{ui:TAKEOFF › BUILD › SEND}}

{{show:takeoff.ifc}}
