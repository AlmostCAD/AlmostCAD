---
program: jdcad
area: DESIGN
kind: command
commands: [replaceface]
keywords: [replace face, extend to face, trim to plane, face to plane, match height, up to face]
related: [cad-offsetface, cad-presspull, cad-guide-edges-threads]
order: 49
---
# Replace Face

Replace Face carries faces to a plane or a flat face. The body grows out to it, or is cut back to it.

## How to use it
1. Click **Replace Face** (open the menu under **MODIFY**).
2. Click the **Source Faces**: the faces to replace.
3. Click the **Target Faces** box, then the plane or flat face they go to (a face of another body works too).
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Source Faces | The faces to replace. |
| Tangent Chain | Takes the faces that run smoothly into the picked ones along with them, like a round on the edge of a top face. On at the start. |
| Target Faces | The plane or flat face the faces go to. |

## Good to know
- The faces are carried square to the target: a top face replaced by a plane above it raises the top; by a plane below it cuts the top down.
- A face of the chain that does not face the target (the side a round runs into) stays where it is.
- "Replace Face: pick a flat face or a plane as the target": a round face cannot be the target.

## Where it is
{{ui:DESIGN › SOLID › MODIFY}}

{{show:replaceface}}
