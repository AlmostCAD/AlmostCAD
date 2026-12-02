---
program: jdcad
area: DESIGN
kind: command
commands: [joint.asbuilt]
keywords: [as built joint, join in place, joint where they are, hinge in place, keep position, assemble in place]
related: [cad-joint, cad-joint-drive, cad-guide-joints]
order: 64
---
# As-Built Joint

As-Built Joint joins two components where they already stand. Nothing moves when you make it. Use it when the parts are already in the right place, as when you modeled them together.

## How to use it
1. Click **As-Built Joint**.
2. In **Components**, click a part of the component that moves, then a part of the component it is joined to.
3. **POSITION** takes the next pick: click the joint origin, the centre of a face, the centre of a round edge, or the middle or an end of an edge. The mark shows where its X, Y and Z point.
4. In **MOTION**, pick the **Type** and its axis, and set **JOINT MOTION LIMITS** the same way as in [Joint](cmd:joint).
5. Click **OK**.

## Tips
- The first component must be a component, not a part at the top level.
- If you pick a third part, the last two you picked are kept.
- The joint's motions move the same way as a [Joint](cmd:joint)'s: from the Sliders panel, by dragging the part, or with [Drive Joints](cmd:joint.drive).

## Where it is
{{ui:DESIGN › SOLID › ASSEMBLE}}

{{show:joint.asbuilt}}
