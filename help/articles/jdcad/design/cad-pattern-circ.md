---
program: jdcad
area: DESIGN
kind: command
commands: [pattern.circ]
keywords: [polar pattern, circular array, bolt circle, copies around, radial pattern, pattern features, suppress instance]
related: [cad-pattern-rect, cad-pattern-path, cad-mirror, cad-sk-patterncirc, cad-guide-patterns-pipes-construction]
order: 24
---
# Circular Pattern

Circular Pattern makes copies around an axis: a bolt circle, spokes, ribs around a hub. It copies bodies, features (timeline steps), faces or components.

## How to use it
1. Click **Circular Pattern** (open the menu under **CREATE**).
2. Pick the **Object Type**, then click what to copy:
   - **Bodies**: click the bodies.
   - **Features**: click the steps on the timeline, or click a face one of them made.
   - **Faces**: click every face of the boss, pocket or hole.
   - **Components**: click a body in the component, or its row in the browser.
3. Click the **Axis**: an origin axis, an axis you made, a straight edge, a sketch line or a round face.
4. Set the **Quantity**. Pick **Full** to go all the way round, or **Angle** and type the **Total Angle**.
5. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Object Type | What is copied: **Bodies** (starts here), **Features** (steps on the timeline, made again at each copy), **Faces** (every face of a boss, pocket or hole) or **Components**. The box under it asks for that kind. |
| Axis | What the copies turn about. |
| Quantity | How many in all, including the original. Starts at 6. |
| Type | **Full** spaces the copies evenly all the way round. **Angle** spreads them over the **Total Angle** (starts at 180 deg). |
| Suppress Copies | Puts a dot on every copy in the canvas. Click a dot to leave that copy out (it turns red); click it again to put the copy back. The line under the box lists the copies left out. |
| Join to original | Bodies only. Joins each copy into the original body. |
| Compute | Features only. **Identical** (starts here) copies the shape each step made. **Adjust** makes each step again where its copy lands, so a cut or an extrude that runs to a face stops at the face under that copy. |

## Tips
- **Features** can copy steps that make or cut a shape: Extrude, Revolve, Sweep, Loft, Hole, Box, Cylinder, Coil, Pipe, Sphere, Torus, Rib, Web, Emboss and Thicken. A step that makes no shape of its own (a fillet, a shell) is refused: copy its faces or its bodies instead.
- A step you pick must come before the pattern on the timeline.
- A copy that cannot be made (it misses the body it joins to) is left out, and the step shows a warning naming it.
- **Faces** closes off the faces you pick with a flat face where they meet the body. What they closed off was solid (a boss) is joined at each copy; what was empty (a pocket or hole) is cut.
- A copy of a feature that would land off the part is not made: the step's tip says how many copies were left out and why ([more](help:cad-guide-patterns-pipes-construction)).

## Where it is
{{ui:DESIGN › SOLID › CREATE}} (open the menu under the group name)

{{show:pattern.circ}}
