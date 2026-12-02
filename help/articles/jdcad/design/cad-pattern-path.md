---
program: jdcad
area: DESIGN
kind: command
commands: [pattern.path]
keywords: [pattern along path, pattern along curve, copies along a line, path array, curve pattern]
related: [cad-pattern-rect, cad-pattern-circ, cad-pipe, cad-guide-patterns-pipes-construction]
order: 25
---
# Pattern on Path

Pattern on Path makes copies along a path: sketch lines and arcs, or body edges. It copies bodies, features (timeline steps), faces or components.

## How to use it
1. Click **Pattern on Path** (open the menu under **CREATE**).
2. Pick the **Object Type**, then click what to copy:
   - **Bodies**: click the bodies.
   - **Features**: click the steps on the timeline, or click a face one of them made.
   - **Faces**: click every face of the boss, pocket or hole.
   - **Components**: click a body in the component, or its row in the browser.
3. Click the **Path**: sketch curves or body edges that join end to end.
4. Set the **Quantity** and the **Distance**.
5. Pick the **Orientation** and click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Object Type | What is copied: **Bodies** (starts here), **Features** (steps on the timeline, made again at each copy), **Faces** (every face of a boss, pocket or hole) or **Components**. The box under it asks for that kind. |
| Path | The curves the copies follow. They must meet end to end. |
| Quantity | How many in all, including the original. Starts at 4. |
| Distance | Starts at 12 in. |
| Distance Type | **Extent** (starts here) spreads the copies over the Distance. **Spacing** is the Distance from one copy to the next. |
| Start Point | How far along the path the objects sit: 0 at its start, 1 at its end. Starts at 0. |
| Flip Direction | Sends the copies back along the path. |
| Orientation | **Identical** keeps every copy turned as the original is. **Path Direction** turns each copy as the path turns. |
| Suppress Copies | Puts a dot on every copy in the canvas. Click a dot to leave that copy out (it turns red); click it again to put the copy back. The line under the box lists the copies left out. |
| Compute | Features only. **Identical** (starts here) copies the shape each step made. **Adjust** makes each step again where its copy lands, so a cut or an extrude that runs to a face stops at the face under that copy. |

## Tips
- Each copy moves by how far its spot on the path is from the start point's, so the objects do not have to sit on the path.
- On a closed path the copies run round past the start. On an open one, a copy past the end is left out and the step says so: shorten the Distance or lower the Quantity.
- Start Point must be from 0 to 1, or OK stays off.
- **Features** can copy steps that make or cut a shape: Extrude, Revolve, Sweep, Loft, Hole, Box, Cylinder, Coil, Pipe, Sphere, Torus, Rib, Web, Emboss and Thicken. A step that makes no shape of its own (a fillet, a shell) is refused: copy its faces or its bodies instead.
- A step you pick must come before the pattern on the timeline.
- A copy that cannot be made (it misses the body it joins to) is left out, and the step shows a warning naming it.
- A copy of a feature that would land off the part is not made: the step's tip says how many copies were left out and why ([more](help:cad-guide-patterns-pipes-construction)).

## Where it is
{{ui:DESIGN › SOLID › CREATE}} (open the menu under the group name)

{{show:pattern.path}}
