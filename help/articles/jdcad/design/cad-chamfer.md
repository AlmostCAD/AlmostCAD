---
program: jdcad
area: DESIGN
kind: command
commands: [chamfer]
keywords: [bevel, break corner, angled edge, cut corner, 45 degree edge, chamfer failed, red edges, two distances, distance and angle, weld prep, weld bevel, 37.5 degree bevel, land]
related: [cad-fillet, cad-presspull, cad-guide-edges-threads]
order: 42
---
# Chamfer

Chamfer cuts a flat angled face across an edge of a solid: the same distance on both sides, two different distances, or a distance and an angle.

## How to use it
1. Click **Chamfer** (it is in the MODIFY group).
2. Click the edges in the **Edges** box.
3. Pick the **Chamfer Type**. It starts at **Equal Distance**.
4. Set the sizes the type asks for.
5. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Edges | The edges to bevel. Click a picked edge again to drop it. |
| Chamfer Type | **Equal Distance**: the same distance on both faces. **Two Distances**: a distance on each face. **Distance and Angle**: a distance on one face and the angle of the bevel from that face. |
| Distance | The size of the cut. Starts at 1/8 in. With Two Distances it reads **Distance 1**. With Two Distances and Distance and Angle it is measured on the narrower of the edge's two faces (a plate's edge face, a tube's end, a disc's rim); an arrow on the edge shows that face, and dragging it changes the distance. |
| Distance 2 | For Two Distances: the distance on the other face. It starts at the same size as Distance 1. |
| Angle | For Distance and Angle: the angle between the face the distance is on and the bevel. Starts at 45 deg; more than 0 and less than 90. |
| Flip | For Two Distances and Distance and Angle: measures the distance on the other face (the arrow moves to it). |

## A weld prep bevel
A 37.5° bevel down the edge of a plate:
1. Pick the plate's edge, and set **Chamfer Type** to **Distance and Angle**.
2. Set **Distance** to the plate's thickness less the land you want (7/16 in on a 1/2 in plate leaves a 1/16 in land), and **Angle** to 37.5 deg.
3. The distance goes down the plate's edge face and the angle is measured from it (the arrow shows it), so there is nothing to flip. Tick **Flip** only for a bevel measured across the top.

It works on a straight edge, on a round one (the rim of a round plate) and on the end of a tube (the distance goes across the tube's end, the wall less the land). A bevel the whole thickness, with no land, works too.

## When it can't be made
The message in the dialog says how many edges can't take the chamfer and why, and those edges turn red in the canvas. The rest of your picks stay as they are. "These 2 edges can't take a 1/2" chamfer: the distance is bigger than the faces beside them allow" means a smaller distance, or dropping the red edges, lets it through. Click a red edge to drop it.

## Tips
- Pick edges before you open the dialog and they are used right away.
- Each size becomes a parameter you can change later in [Change Parameters](cmd:parameters).
- For a rounded edge, use [Fillet](cmd:fillet).
- If an edge you picked is gone after you change an earlier step, the chamfer cuts the rest and its step turns yellow. See [When a step turns yellow or red](help:cad-guide-timeline-warnings).

## Where it is
{{ui:DESIGN › SOLID › MODIFY}}

{{show:chamfer}}
