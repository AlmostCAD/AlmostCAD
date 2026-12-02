---
program: jdcad
area: DESIGN
kind: command
commands: [pattern.rect]
keywords: [linear pattern, array, rectangular array, repeat body, copies in a row, pattern features, pattern faces, suppress instance, skip copy]
related: [cad-pattern-circ, cad-pattern-path, cad-mirror, cad-sk-patternrect, cad-guide-patterns-pipes-construction]
order: 23
---
# Rectangular Pattern

Rectangular Pattern makes copies in a straight row, and a second row if you want a grid. It copies bodies, features (timeline steps), faces or components.

## How to use it
1. Click **Rectangular Pattern**.
2. Pick the **Object Type**, then click what to copy:
   - **Bodies**: click the bodies.
   - **Features**: click the steps on the timeline, or click a face one of them made.
   - **Faces**: click every face of the boss, pocket or hole.
   - **Components**: click a body in the component, or its row in the browser.
3. Click the direction in the **Direction 1** box: an axis, a body edge or a sketch line.
4. Set the **Quantity** and the **Distance**.
5. Open the **DIRECTION 2** group if you want a second row. Click **OK** when done.

## Options
| Option | What it does |
| --- | --- |
| Object Type | What is copied: **Bodies** (starts here), **Features** (steps on the timeline, made again at each copy), **Faces** (every face of a boss, pocket or hole) or **Components**. The box under it asks for that kind. |
| Direction 1 | The way the copies go. |
| Quantity | How many in all, including the original. Starts at 3. |
| Distance | Starts at 12 in. |
| Distance Type | **Spacing** is the gap from one copy to the next. **Extent** is the whole length from the first to the last. It applies to both directions. |
| Flip Direction | Runs the row the other way. |
| DIRECTION 2 | An optional second direction, for a grid. It has its own Quantity (starts at 1) and Distance (starts at 12 in). The group starts closed. |
| Suppress Copies | Puts a dot on every copy in the canvas. Click a dot to leave that copy out (it turns red); click it again to put the copy back. The line under the box lists the copies left out. |
| Join to original | Bodies only. Joins each copy into the original body instead of making new ones. |
| Compute | Features only. **Identical** (starts here) copies the shape each step made. **Adjust** makes each step again where its copy lands, so a cut or an extrude that runs to a face stops at the face under that copy. |

## Tips
- Use **Extent** when you know the total run and want AlmostCAD to space the copies evenly.
- **Features** can copy steps that make or cut a shape: Extrude, Revolve, Sweep, Loft, Hole, Box, Cylinder, Coil, Pipe, Sphere, Torus, Rib, Web, Emboss and Thicken. A step that makes no shape of its own (a fillet, a shell) is refused: copy its faces or its bodies instead.
- A step you pick must come before the pattern on the timeline.
- A copy that cannot be made (it misses the body it joins to) is left out, and the step shows a warning naming it.
- **Faces** closes off the faces you pick with a flat face where they meet the body. What they closed off was solid (a boss) is joined at each copy; what was empty (a pocket or hole) is cut.
- For holes in a sketch, use [Rectangular Pattern](cmd:sk.patternRect) in the SKETCH tab.
- A copy of a feature that would land off the part is not made: the step's tip says how many copies were left out and why ([more](help:cad-guide-patterns-pipes-construction)).

## Where it is
{{ui:DESIGN › SOLID › CREATE}}

{{show:pattern.rect}}
