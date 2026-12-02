---
program: jdcad
area: DESIGN
kind: command
commands: [mirror]
keywords: [mirror body, flip copy, symmetric part, reflect body, mirror plane, mirror features, mirror faces, mirror component]
related: [cad-pattern-rect, cad-sk-mirror, cad-guide-patterns-pipes-construction]
order: 26
---
# Mirror

Mirror makes a mirror-image copy across a plane. It copies bodies, features (timeline steps), faces or components.

## How to use it
1. Click **Mirror** (open the menu under **CREATE**).
2. Pick the **Object Type**, then click what to copy:
   - **Bodies**: click the bodies.
   - **Features**: click the steps on the timeline, or click a face one of them made.
   - **Faces**: click every face of the boss, pocket or hole.
   - **Components**: click a body in the component, or its row in the browser.
3. Click the **Mirror Plane**: an origin plane, a plane you made, or a flat face.
4. For bodies, pick the **Operation**: **New Body** or **Join**.
5. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Object Type | What is copied: **Bodies** (starts here), **Features** (steps on the timeline, made again at each copy), **Faces** (every face of a boss, pocket or hole) or **Components**. The box under it asks for that kind. |
| Mirror Plane | The plane the copy is flipped across. |
| Operation | Bodies only. **New Body** keeps the copy as its own body. **Join** fuses it to the original. |
| Compute | Features only. **Identical** (starts here) copies the shape each step made. **Adjust** makes each step again where its copy lands, so a cut or an extrude that runs to a face stops at the face under that copy. |

## Tips
- **Join** fuses the copy to the original. Use it to build a symmetric part from one half.
- A mirrored component is a new component with the mirrored bodies in it. Its sketches and construction stay with the original.
- **Features** can copy steps that make or cut a shape: Extrude, Revolve, Sweep, Loft, Hole, Box, Cylinder, Coil, Pipe, Sphere, Torus, Rib, Web, Emboss and Thicken. A step that makes no shape of its own (a fillet, a shell) is refused: copy its faces or its bodies instead.
- A step you pick must come before the pattern on the timeline.
- A copy that cannot be made (it misses the body it joins to) is left out, and the step shows a warning naming it.
- To mirror sketch curves, use [Mirror](cmd:sk.mirror) in the SKETCH tab.
- No plane in the right place? Make one with [Offset Plane](cmd:plane.offset) or [Midplane](cmd:plane.mid).

## Where it is
{{ui:DESIGN › SOLID › CREATE}} (open the menu under the group name)

{{show:mirror}}
