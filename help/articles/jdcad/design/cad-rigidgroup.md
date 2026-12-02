---
program: jdcad
area: DESIGN
kind: command
commands: [rigidgroup]
keywords: [rigid group, lock components together, move as one, weld components, group parts]
related: [cad-rigidgroup-dissolve, cad-joint, cad-guide-moving-parts, cad-guide-components]
order: 68
---
# Rigid Group

Rigid Group locks components together so they move as one. A joint, a drag or a Move/Copy of one of them moves them all, as they stood when you made the group.

## How to use it
1. Click **Rigid Group** (open the menu under **ASSEMBLE**).
2. Click the parts to lock together. A click on a part picks its whole component. The **Components** box lists them.
3. Click **OK**. RigidGroup1 goes in the timeline and in the browser under **Relationships › Rigid Groups**.

## Good to know
- Pick at least two components. A part on the top level is refused: use Create Components from Bodies first.
- The group keeps them as they stood when it was made. When a step before it moves one of them (a joint's motion, a Move), the others move the same way.
- A joint between two components of one group is refused: they move together already.
- Making a group with a component that is in another group joins the two groups into one.
- To free them again, use [Dissolve Rigid Group](cmd:rigidgroup.dissolve) or delete the step.

## Where it is
{{ui:DESIGN › SOLID › ASSEMBLE}}

{{show:rigidgroup}}
