---
program: jdcad
area: DESIGN
kind: command
commands: [hole]
keywords: [drill, bore, all sketch points, all points, counterbore, countersink, cbore, csink, tapped hole, tap, tap drill, bolt hole, H key, pipe tap, NPT hole, taper tapped, hole on face, offset from edge]
related: [cad-sk-point, cad-extrude, cad-part-insert, cad-guide-parts, cad-thread, cad-guide-edges-threads]
order: 22
---
# Hole

Hole drills a simple, counterbored or countersunk hole at each sketch point you pick, or one hole on a face at two distances from its edges. A hole can be plain, tapped, or taper tapped for pipe.

## How to use it
1. Click **Hole** or press {{key:H}}.
2. Pick the **Placement**:
   - **From Sketch Points**: click the points in the **Sketch Points** box (a sketch with a [Point](cmd:sk.point) where each hole goes).
   - **On Face**: click the face where the hole goes, then a straight edge for **Reference 1** and another for **Reference 2**. An offset starts at how far your click was from its edge until you type it; a distance you type stays.
3. Pick the **Hole Type** and the **Tap Type**, and set the sizes.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Sketch Points | The points that get a hole (From Sketch Points). |
| All Sketch Points | Every point of the picked points' sketch gets a hole, and so does a point you add to that sketch later: the hole picks it up the next time the model rebuilds. Corners of rectangles, line ends and circle centers are left out. |
| Face | The flat face the hole goes in (On Face). The hole is drilled square into it. |
| Placement | **From Sketch Points** or **On Face**. |
| Reference 1, Offset 1 | A straight edge and the hole center's distance from it. |
| Reference 2, Offset 2 | A second straight edge, not parallel to the first, and the distance from it. |
| Hole Type | **Simple**, **Counterbore** or **Countersink**. |
| Tap Type | **Simple**: a plain hole. **Tapped**: drilled with the thread's tap drill and threaded. **Taper Tapped**: a pipe thread (NPT). |
| Thread Type, Size, Designation, Class, Rotation | The thread of a tapped hole, as in [Thread](cmd:thread). Taper Tapped always takes Pipe (NPT); Tapped takes the unified inch and metric threads. |
| Modeled | Tapped holes: cut the thread into the wall. Off, the wall keeps the tap drill size and shows the thread. |
| Diameter | Hole size, for a Simple hole. Starts at 13/32 in. |
| Extents | **Distance** drills to a depth. **All** drills all the way through. |
| Depth | How deep, for Distance. Starts at 1/2 in. |
| Full Tap Depth | Through holes that are tapped: thread the whole wall. On at the start. |
| Thread Depth | How deep the thread goes. Starts at 3/8 in. No deeper than the hole. |
| C-Bore Diameter, C-Bore Depth | Counterbore width and depth. Start at 5/8 in and 1/4 in. A tapped hole's counterbore must be bigger than its tap drill. |
| C-Sink Diameter | Countersink top width. Starts at 3/4 in. |
| Flip Direction | Drills the other way. |

## Tapped holes
- The drill is the tap drill the thread data gives (a 3/8-16 UNC hole is drilled 5/16 in). There is no Diameter box.
- A Taper Tapped hole is a cone, 1 in 16 on the diameter, the thread depth deep (the pipe size's effective thread length when the thread runs all the way), then the drill goes on straight.
- The hole keeps the thread's note (like "3/8-16 UNC-2B") for drawings.

## Tips
- Dimension sketch points from an edge so the holes land where you want them, or use On Face.
- Turn on **All Sketch Points** on a sketch made only for hole centers: add a point to it later and its hole follows without editing the Hole.
- To drop in real hardware, see [Insert Part](cmd:part.insert).

## Where it is
{{ui:DESIGN › SOLID › CREATE}} · key {{key:H}}

{{show:hole}}
