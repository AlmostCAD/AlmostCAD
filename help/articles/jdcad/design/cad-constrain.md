---
program: jdcad
area: DESIGN
kind: command
commands: [constrain]
keywords: [constrain components, tangent, center, mate, roll on a face, centered between walls, offset limits, rest]
related: [cad-joint, cad-joint-drive, cad-motion-sliders, cad-guide-moving-parts]
order: 67
---
# Constrain Components

Constrain Components puts one component against another by their faces. **Tangent** sets a cylinder or a sphere touching a flat face, a cylinder or a sphere. **Center** puts a component in the middle between two faces of another one.

## How to use it
1. Click **Constrain Components** (open the menu under **ASSEMBLE**).
2. Pick the **Type**: Tangent or Center.
3. Under **COMPONENT 1**, click the face on the component that moves.
4. Under **COMPONENT 2**, click the face (or faces) on the component it goes against. The preview moves component 1 there.
5. Set **Offset** if you want a gap, and tick **Flip** for the other side.
6. Click **OK**. The constraint is named by its type: Tangent1, Center1.

## Tangent
- One face on each component. At least one of them must be round: a cylinder or a sphere.
- A cylinder against a flat face is laid down with its side on the face. A cylinder against another cylinder is turned parallel to it.
- **Flip** puts it on the other side of a flat face, or inside a round one instead of outside.

## Center
- Pick one face on one component and two parallel flat faces on the other (either way round).
- One face is centered by its middle: a flat face's center, a cylinder's axis, a sphere's center.
- Two faces on each side line up their middles, turned parallel first.
- **Offset** moves it off the middle; **Flip** moves it the other way.

## Offset limits
Tick **Limits** under **OFFSET LIMITS** to give the offset a **Minimum** and a **Maximum**. The offset then shows as a row in the Sliders panel and in Drive Joints, and stops at its limits. **Rest** is a value field: the offset the Sliders panel goes back to with Go to Rest. It starts at 0 in for a new constraint, and at its offset when you edit one.

## Good to know
- Component 1 moves. A grounded component cannot be component 1: unground it, or pick the faces the other way round.
- From the constraint on, component 1 moves with component 2: a later Move/Copy or joint of component 2 takes it along.
- The offset is a parameter named after the constraint (Tangent1), so a formula can drive it.

## Where it is
{{ui:DESIGN › SOLID › ASSEMBLE}}

{{show:constrain}}
