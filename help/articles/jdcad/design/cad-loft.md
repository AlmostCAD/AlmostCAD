---
program: jdcad
area: DESIGN
kind: command
commands: [loft]
keywords: [transition, blend shapes, square to round, loft between, ruled]
related: [cad-sweep, cad-extrude]
order: 27
---
# Loft

Loft joins two or more shapes into one solid that changes from one to the next, like a square-to-round transition.

## How to use it
1. Make a sketch for each shape. Put them on different planes, like ones made with [Offset Plane](cmd:plane.offset).
2. Click **Loft** (open the menu under **CREATE**).
3. Click the shapes in the **Profiles** box in order, from one end to the other. You need at least two.
4. Turn on **Ruled (straight sides)** if you want flat, straight sides. Leave it off for a smooth blend.
5. Pick the **Operation** and click **OK**.

## Tips
- The order you click the shapes is the order the loft follows.
- Each shape should be a closed outline you can pick as a profile.
- For a shape that follows a curved path, use [Sweep](cmd:sweep).

## Where it is
{{ui:DESIGN › SOLID › CREATE}} (open the menu under the group name)

{{show:loft}}
