---
program: jdcad
area: DESIGN
kind: command
commands: [web]
keywords: [cross ribs, egg crate, grid of walls, partition, divider walls, stiffening web]
related: [cad-rib, cad-shell, cad-guide-patterns-pipes-construction]
order: 34
---
# Web

Web turns open sketch curves into thin walls that grow down from the sketch to the faces under them. The curves may cross: crossing walls are joined into one.

## How to use it
1. Draw open lines in a sketch on the top of a pocket or an open box.
2. Click **Web** (open the menu under **CREATE**) and click the lines.
3. Set the **Thickness** and click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Curves | Open curves of one sketch. Each makes a wall. |
| Type | **Symmetric** (starts here) about each curve, or **One Side** of it (**Flip Direction** puts it on the other side). |
| Thickness | Starts at 1/4 in. |
| Extent Type | **To Next** (starts here) grows it until the part closes it off. **Depth** grows it a set **Depth** (starts at 1 in). |
| Flip Direction (DEPTH) | Grows it the other way. With it off, AlmostCAD takes the side the part closes off. |

## Tips
- Each wall runs on past its curve's ends to the walls it meets.
- The walls grow against the sketch's facing first (down from a sketch on a top face).

## Where it is
{{ui:DESIGN › SOLID › CREATE}} (open the menu under the group name)

{{show:web}}
