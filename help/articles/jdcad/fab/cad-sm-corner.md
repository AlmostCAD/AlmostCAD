---
program: jdcad
area: DESIGN
kind: command
commands: [sm.corner]
keywords: [corner closure, close corner, open corner, half-open corner, closed corner, overlap corner, corner seam, miter corner, corner gap]
related: [cad-sm-hem, cad-sm-flange, cad-sm-rules, cad-sm-rip, cad-sm-convert, cad-guide-sheet-metal-basics]
order: 35
---
# Corner Closure

Corner Closure closes the corner where two flanges of one sheet metal body meet. The two walls end on a symmetric gap, or one flange runs over the end of the other.

## How to use it
1. Click **Corner Closure**.
2. Click an edge of each flange at the corner ("Select an edge of each flange at the corner"). Any straight edge of the flange works: its wall, its bend or its end. The first flange you pick leads. A third pick takes the place of the second.
3. Pick the **Alignment** and set the **Gap**.
4. Pick the relief, extents and bend transition if you want something other than the defaults.
5. Click OK.

## Open, half-open and closed corners
- **Symmetric gap**: both walls are cut on the line halfway between them, half the Gap on each side. Both ends are mitered.
- **Overlap gap** with **Overlap** at 0: an open corner. The first flange runs to the inside face of the other. The other stops **Gap** short of the first one's inside face.
- **Overlap gap** with **Overlap** at 1: a half-open corner. The first flange runs on over the other's whole end. Values in between run it that part of a thickness past the inside face.
- **Flip Overlap** makes the other flange the one that runs over.

In Overlap gap, the bend of the flange that stops short also stops Gap short of where the first flange's bend starts, so the two bends never take the same metal. With a corner relief, the bend of the flange that runs over (the first, or the other with Flip Overlap) ends at the corner, where the relief takes its end: only its wall runs on past the corner, so the flat pattern has no short piece of bend past the relief.

## Options
| Option | What it does |
| --- | --- |
| Edges | One edge on each of the two flanges at the corner. |
| Alignment | **Symmetric gap** or **Overlap gap**. |
| Gap | The space left between the two flanges. Starts at the rule's **Miter Gap**. It must be more than zero: walls that touch can't be unfolded. |
| Overlap | Overlap gap only. From 0 (open corner) to 1 (half-open corner). Starts at 1. |
| Flip Overlap | Overlap gap only. The other flange runs over. |
| Corner Relief Shape | The corner relief cut where the two bends' start lines meet. **Default** uses the rule's corner relief (or the corner override below). **Round** or **Square** with a **Relief Size**, or **None**. |
| Width Extents | **Align**: each flange's end follows the closure's line. **Perpendicular**: each flange ends square to its own edge, as far as all of it stays clear of that line. |
| Bend Transition | **Smooth** (the default): the closure's line cuts through the bend. **Straight line**: in the flat pattern the bend's cut edge at the corner runs straight, not curved; the 3D corner is the same as Smooth. **Trim to bend**: the bend ends square where the closure first reaches it. |
| 2-Bend Corner Override | Its own **Corner Relief** and **Corner Relief Size** for a corner where two bends meet. |
| 3-Bend Corner Override | The same for a corner where a third bend runs through. The override that doesn't match the corner is grayed, for example "This is a 2-bend corner". |

A **Corner Relief Shape** other than Default wins over a corner override, and a corner override wins over the rule.

## Tips
- Corner Closure works on flanges made with [Flange](cmd:sm.flange), and on a box made with [Rip](cmd:sm.rip) and [Convert to Sheet Metal](cmd:sm.convert).
- If the two ends would take the same metal, or run into metal already there, it is refused and both walls are named, for example "Wall 1 of CornerClosure1 overlaps wall 2 of CornerClosure1 at the corner: set a Gap, use an Open corner, or shorten one of them."
- Other messages you may see: "Those flanges do not meet at a corner", "Those edges are on one flange: pick one edge on each of the two flanges at the corner", "Overlap must be between 0 and 1".
- The flat pattern unfolds the closed corner like any other: check it with [Create Flat Pattern](cmd:sm.flat).

> Note: Check the first corner you make with Width Extents or Bend Transition against a test piece before you lean on it for a job.

## Where it is
{{ui:DESIGN › SHEET METAL › MODIFY}}

{{show:sm.corner}}
