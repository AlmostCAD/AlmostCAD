---
program: jdcad
area: DESIGN
kind: command
commands: [part.insert]
keywords: [hardware, bolt, structural bolt, a325, a490, heavy hex nut, f436, beveled washer, screw, nut, washer, fastener, rivet, bearing, motor, nema 17, library, cap screw, tek screw, strut fitting, unistrut, b-line, channel nut, beam clamp, rod coupling, coupling nut, concrete insert, rack cabinet, server rack, raised floor panel]
related: [cad-part-library, cad-parts-strut, cad-parts-hangers, cad-parts-datacenter, cad-mcm-insert, cad-anchor, cad-hole, cad-guide-parts]
order: 95
---
# Insert Part

Insert Part places real hardware, strut fittings, hangers and supports and data center equipment from the parts library on hole edges, faces or sketch points, or free anywhere in the model.

## How to use it
1. Click **Insert Part**. The picker opens.
2. Pick a family from the dropdown. Use **Filter sizes (e.g. 3/8)** to find a size. Click a size in the list. A drawing and a line of facts show beside it. A strut or hanger part's line in the list is its part number and a few words that tell it apart, like "P1065 2-hole 3-1/2" or "67SS-3/8 3/8-16".
3. Click the **Placement**: a round hole edge, a face or a sketch point. A straight edge is refused. Or leave the Placement empty to put the part in free (see below).
4. Set the options (below), then click **OK**.

## Put a part in free
You do not have to pick anything. With the Placement empty, the part goes in free: at the origin to start, with its axis pointing up.
- A **POSITION** group shows **X**, **Y** and **Z** (where the part goes) and **Points Along** (which way its axis points: +Z, -Z, +X, -X, +Y or -Y). They are values like Rotation and Offset, so you can type an expression, change them later and drive them from a parameter.
- The same handle as [Move/Copy](cmd:move) shows on the part: drag an arrow to slide it along that axis, a square to slide it in a plane, or the ball to slide it freely. A drag lands on 1/16 in. Hold {{key:Shift}} to drag free. A box by the handle shows the number and takes one you type.
- A free part is tied to nothing, so **Anchor to Part** and **Fit to Hole** are not shown. Pick a hole, face or sketch point and POSITION goes away: the part goes there as before.
- To move a free part afterward, use [Move/Copy](cmd:move) like any other body, or double-click it in the timeline to change its POSITION.

## The families
| Group | Parts |
| --- | --- |
| Fasteners | Hex Cap Screw, Heavy Hex Structural Bolt, Socket Head Cap Screw, Hex Nut, Heavy Hex Nut, Flat Washer (SAE), Flat Washer (USS), Hardened Washer, Beveled Washer, Split Lock Washer, Threaded Rod (see [Structural bolts](help:cad-parts-structural)) |
| Sheet Metal Fasteners | Self-Drilling Screw, Sheet Metal Screw (Zip), Blind Rivet |
| Bearings & Motion | Ball Bearing, Pillow Block Bearing, Stepper Motor (NEMA) |
| Strut and Fittings | Channel Nut, Square Washer, Flat Plate Fitting, 90° Angle Fitting, Angled Fitting, Z Fitting, U Fitting (see [Strut fittings](help:cad-parts-strut)) |
| Hangers and Supports | Beam Clamp, Rod Coupling, Concrete Insert, Retainer Strap, Swivel Nut (see [Hangers and supports](help:cad-parts-hangers)) |
| Data Center | Rack Cabinet, Raised Floor Panel (see [Data center parts](help:cad-parts-datacenter)) |

## Options
| Option | What it does |
| --- | --- |
| Length | The screw, rod or insert length. A concrete insert lists each printed length with its part number, like 24" B22-I-24. A rod or insert cut to a length that is not on the list keeps it as a line of its own. |
| Material, Type | The material and type of the part. Data center equipment is **As supplied**. A strut or hanger part lists only the finishes its maker prints for that part number; when there is just one, Material is not shown. |
| Fit to Hole | Screws and rivets: picks the size and stock length to suit the hole. A threaded rod placed on a beam clamp or a rod coupling takes its rod size, and a rod coupling placed on a threaded rod takes the rod's thread. The dialog shows "Fitted:" and what it chose. |
| FASTENER STACK | Cap screws and structural bolts. For a cap screw: **Under Head** (None, Flat Washer (SAE) or Flat Washer (USS)), **Nut** (None, Hex Nut or Jam Nut), **Under Nut** and **Lock Washer**. For a structural bolt: **Under Head** (None or Hardened Washer (F436)), **Nut** (None or Heavy Hex Nut) and **Under Nut** (None, Hardened Washer (F436) or Beveled Washer (F436)); no Lock Washer. The nut side seats under what the bolt goes through (the flange of a beam, not the whole beam). |
| Flip Direction | Puts the part in from the other side. |
| Rotation, Offset | Turns the part, or moves it along the hole. Offset moves the part and the washer under its head; the nut and its washers stay on the far face. With Fit to Hole on, the length grows by the Offset. |
| Anchor to Part | Ties the part to the body under it, so it moves with it. Not shown for a free part. |
| X, Y, Z, Points Along | Where a free part goes and which way its axis points. Shown only with the Placement empty. |

## Tips
- To drag parts onto the model from pictures, use the [Parts Library](cmd:part.library).
- A beam clamp placed on a beam from Insert Frame goes on the edge of the flange nearest the point, and a threaded rod placed on a beam clamp hangs down from its rod hole. A clamp that does not fit the flange is said in the dialog. See [Hangers and supports](help:cad-parts-hangers).
- If you cannot find what you need, [Insert McMaster-Carr Part](cmd:mcm.insert) can bring in almost any vendor part by number.
- Inserted parts are counted in the [Bill of Materials](cmd:bom).
- When the same part goes in more than once, each one gets its own name in the browser: the second is the part's name with "(2)" after it, the third "(3)", and so on. The Bill of Materials still counts them together as one part.

## Where it is
{{ui:DESIGN › SOLID › INSERT}}

{{show:part.insert}}
