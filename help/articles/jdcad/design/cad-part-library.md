---
program: jdcad
area: DESIGN
kind: command
commands: [part.library]
keywords: [parts library, drag and drop, drag parts, content center, toolbox, hardware library, tiles, fasteners, screws, nuts, washers, rivets, bearings, motors, strut fittings, unistrut, b-line, channel nut, splice plate, angle fitting, hangers, supports, beam clamp, retainer strap, rod coupling, swivel nut, concrete insert, data center, rack, server rack, rack cabinet, raised floor, floor tile, perforated tile]
related: [cad-part-insert, cad-guide-parts, cad-parts-strut, cad-parts-hangers, cad-parts-datacenter, cad-mcm-insert, cad-appearance]
order: 94
---
# Parts Library

The Parts Library shows the parts library as pictures. Drag a part onto a hole, a face, a sketch point or the empty canvas, and it goes in there.

## How to use it
1. Click **Parts Library**. The PARTS LIBRARY window opens beside the model.
2. Open a folder: Fasteners, Sheet Metal Fasteners, Bearings & Motion, Strut and Fittings, Hangers and Supports or Data Center. Each part shows as a picture of its side with its name under it (a rack cabinet from the front).
3. Press on a part and drag it over the model. The hole edge or face it would go on lights up.
4. Let go. The part goes in there.
5. Drop as many parts as you need, then click **Close**.

## Where a part can go
| Drop it on | What happens |
| --- | --- |
| A round hole edge | The part goes in the hole. A cap screw or rivet picks the size that fits the hole. Any screw or rivet gets a stock length that reaches through, like **Fit to Hole** in Insert Part. |
| A hole's wall | The part goes into the hole from the end nearest where you let go. Screws and rivets fit the hole the same way. |
| A flat face | The part sits on the face where you let go. |
| A sketch point | The part goes on the point. |
| A straight edge | The face under it is used. |
| A curved face a part cannot sit on (not flat, not a hole's wall) | The part goes in free where you let go on that face, with its axis pointing up. |
| An empty spot of the canvas | The part goes in free, on the ground (the plane Z = 0) under the pointer, on 1/16 in, with its axis pointing up. If you look along the ground, it goes on the plane through the origin that faces you. Move it where it belongs with [Move/Copy](cmd:move). |

Other parts, and screws on a flat face or a sketch point, go in at their standard starting size: a hex cap screw is 3/8-16 x 1, a flat washer 3/8, a channel nut the Unistrut P1008 (3/8-16 with spring), a 90° angle fitting the P1026, a beam clamp the B-Line 67SS-3/8, a retainer strap the Unistrut P1656A, a rod coupling the Unistrut HRCN037, a swivel nut the Unistrut P2679-6, a concrete insert the B22-I-24, a rack cabinet the APC AR3100 (42U, 600 x 1070 mm), a floor panel the Tate ConCore 1000.

A part dropped on a strut channel member from Insert Frame goes on the center line of the face you drop it on (the slot face, the back or a side), at the point along the strut where you let go, with its first leg or long side along the strut. Dropped into the slot, it goes on the slot face. A channel nut dropped on the strut's slot face, back, a side or a rounded edge goes in the slot, under the lips. See [Strut fittings](help:cad-parts-strut).

A beam clamp dropped on a beam from Insert Frame goes on the edge of the flange nearest where you let go, gripping it. A threaded rod dropped on a beam clamp hangs down from its rod hole at the clamp's rod size, and a rod coupling dropped on a threaded rod goes on the rod's nearest end at its thread. A retainer strap dropped on a beam clamp goes on the clamp's rod, under it, running across the flange; a swivel nut goes on a threaded rod's nearest end, or on a clamp's rod hole. A concrete insert sits in the face you drop it on, its slot in the face. If a part goes in with a warning, like a clamp on a flange thicker than it takes, the library says so. See [Hangers and supports](help:cad-parts-hangers).

A rack cabinet stands on the face, centred where you let go. A floor panel lies on it. To turn a rack, double-click it in the timeline and set **Rotation** in Insert Part. See [Data center parts](help:cad-parts-datacenter) for the models and their sizes.

## Find a part
- Type in **Search** to find a kind of part by its name, like "nut" or "washer".
- Type a size, like "3/8-16 hex nut", "48U rack" or "25% perforated tile", or a strut or hanger part number like "P1026" or "PFL050", to get that part as its own picture. Drop it and it goes in at that size.
- A part number that is not in the library yet is named, with why, like "The parts library has no P1750 yet: ...".
- In the search box, press {{key:Esc}} to clear it. Press it again to close the library. If nothing matches, the library says so.

## Change your mind
- Press {{key:Esc}} while you drag a part to let go of it. Nothing goes in.
- Each part you drop is one Insert Part in the timeline, so {{key:Ctrl+Z}} takes the last one back. The library stays open.
- To change a part's size, length or washers and nut later, double-click it in the timeline. It opens in [Insert Part](cmd:part.insert).

## Without dragging
- Double-click a part, or click it and press {{key:Enter}}, to open [Insert Part](cmd:part.insert) with that part chosen. The library closes. Pick the part's size, length and fastener stack there, then its placement.
- Right-click a part for **Insert Part…**.
- Click a folder, or press {{key:Enter}} or {{key:Space}} on it, to open or close it. The folders you leave open stay open the next time.

## Where it is
{{ui:DESIGN › SOLID › INSERT}}

{{show:part.library}}
