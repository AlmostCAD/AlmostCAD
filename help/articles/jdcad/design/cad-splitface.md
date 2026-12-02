---
program: jdcad
area: DESIGN
kind: command
commands: [splitface]
keywords: [split face, divide face, face in two, imprint, split line]
related: [cad-splitbody, cad-appearance, cad-guide-edges-threads]
order: 50
---
# Split Face

Split Face cuts faces in pieces with a plane, a face or sketch curves. The body stays one body; the face is now two (or more) you can pick on their own, for a finish on part of a face or a Press Pull of part of it.

## How to use it
1. Click **Split Face** (open the menu under **MODIFY**).
2. Click the **Faces to Split**.
3. Click the **Splitting Tool** box, then a plane, a face, or sketch curves.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Faces to Split | The faces to cut in pieces. |
| Splitting Tool | One plane or face, or sketch curves (lines, arcs and circles, pushed square to their sketch). Picking a plane or face after curves replaces them. |
| Extend Splitting Tool | Carries a face on past its edges and a sketch line on past its ends, so it crosses the whole face. On at the start. |

## When it can't be made
"The splitting tool does not cross the picked faces": move the tool, or tick Extend Splitting Tool.

## Where it is
{{ui:DESIGN › SOLID › MODIFY}}

{{show:splitface}}
