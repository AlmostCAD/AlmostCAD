---
program: jdcad
area: DESIGN
kind: command
commands: [offsetface]
keywords: [offset face, move face, thicken face, grow face, shrink face, bigger hole, smaller hole, round face offset]
related: [cad-presspull, cad-replaceface, cad-guide-edges-threads]
order: 48
---
# Offset Face

Offset Face moves faces, flat or round, out from the body or into it by a distance. The body grows or shrinks to them.

## How to use it
1. Click **Offset Face** (open the menu under **MODIFY**).
2. Click the **Faces** to move.
3. Set the **Distance**. It starts at 1/16 in.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Faces | The faces to move. Flat and round faces both work. |
| Distance | How far. A positive distance moves the face out of the body (it grows); a negative one moves it in (it shrinks). |

## Tips
- A hole's wall faces into the hole: a negative distance makes the hole bigger, a positive one smaller.
- For one flat face, [Press Pull](cmd:presspull) does the same with an arrow to drag.

## Where it is
{{ui:DESIGN › SOLID › MODIFY}}

{{show:offsetface}}
