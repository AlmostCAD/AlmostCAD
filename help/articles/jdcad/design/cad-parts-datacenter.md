---
program: jdcad
area: DESIGN
kind: reference
commands: [part.library, part.insert]
keywords: [data center, rack, server rack, rack cabinet, 42u, 48u, netshelter, apc, vertiv, tripp lite, raised floor, access floor, floor panel, floor tile, perforated tile, grate, tate, concore, directperf, grateaire, directaire, eia-310, 19 inch rack]
related: [cad-part-library, cad-part-insert, cad-bom]
order: 96
---
# Data center parts

The Data Center folder of the [Parts Library](cmd:part.library) has rack cabinets and raised floor panels at the sizes their makers print. Use them to lay out a room and check that duct, steel and hangers clear them.

## Rack cabinets
| Model | Rack units | Outside, W x D x H (in) | mm |
| --- | --- | --- | --- |
| APC NetShelter SX AR3100 | 42U | 23.62 x 42.13 x 78.39 | 600 x 1070 x 1991 |
| APC NetShelter SX AR3300 | 42U | 23.62 x 47.24 x 78.39 | 600 x 1200 x 1991 |
| APC NetShelter SX AR3350 | 42U | 29.53 x 47.24 x 78.39 | 750 x 1200 x 1991 |
| APC NetShelter SX AR3357 | 48U | 29.53 x 47.24 x 88.9 | 750 x 1200 x 2258 |
| Vertiv VR3100 | 42U | 23.6 x 43.3 x 78.6 | 600 x 1100 x 2000 |
| Tripp Lite SR42UBWD | 42U | 29.63 x 43.0 x 78.5 | 750 x 1092 x 1994 |

- A rack is drawn as its outside box, the size the duct and steel have to clear. Its doors and rails are not drawn.
- Its card shows the load rating and the empty weight from the maker's sheet. The 19 in rails follow EIA-310: 1.75 in for each rack unit, and holes 18.312 in apart across the rack.
- A rack stands on the face you drop it on, centred where you let go. To turn it, double-click it in the timeline and set **Rotation**.

## Raised floor panels
| Panel | Size (in) | Thick (in) | Air |
| --- | --- | --- | --- |
| Tate ConCore 1000 | 24 x 24 | 1-3/8 | solid |
| Tate ConCore 1250 | 24 x 24 | 1-3/8 | solid |
| Tate ConCore 1500 | 24 x 24 | 1-3/8 | solid |
| Tate DirectPerf 25% | 24 x 24 | 1-3/8 | 25% open |
| Tate GrateAire 56% | 24 x 24 | 1-11/16 | 56% open |
| Tate DirectAire 68% | 23.975 to 23.995 square | 2 | 68% open |

- A panel is drawn as its square and its thickness. The open area of an airflow panel is in its name and card. Its holes are not cut.
- A panel lies on the face you drop it on. To cover a floor, place one panel, then use [Rectangular Pattern](cmd:pattern.rect): pick the panel, pick an edge for **Direction 1** and, under DIRECTION 2, one for **Direction 2**, and give each a **Quantity** and a **Distance** of 24 in. Each copy counts in the Bill of Materials.

## In the browser and the Bill of Materials
- The browser lists racks and panels in an Equipment folder under Bodies, beside the Hardware folder.
- The Bill of Materials lists them under EQUIPMENT, with the weight the maker prints. If you give one a [Physical Material](cmd:material), it is weighed by that material instead.
- Where the sheet prints no weight, the weight is left blank. Most floor panels have none.

## When the sheets disagree
Some makers' sheets disagree on a number for the same part, such as the Vertiv VR3100's rolling load, the Tripp Lite SR42UBWD's width or the Tate ConCore 1500's thickness. Those parts' cards say so: check against the maker's current datasheet before you rely on it.

## Not in the library yet
Raised floor pedestals and stringers, ladder rack, cable tray and aisle containment are not in the library. Searching for them says so.
