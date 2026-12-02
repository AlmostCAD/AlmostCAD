---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.disconnect]
keywords: [unhook, detach, unlink, let go, separate, cut loose, break connection, part from main]
related: [cad-guide-takeoff-disconnect-delete, cad-takeoff-delete, cad-guide-takeoff-connectors, cad-guide-takeoff-two-systems]
order: 180
---
# Disconnect

Parts what is picked from what it is connected to. Nothing is deleted and nothing moves.

## How to use it
1. Pick the piece. See [Pick and drag](help:cad-guide-takeoff-pick).
2. Click **Disconnect** or press {{key:D}}.
3. A message says what let go, for example "Disconnected D-1 from R-2".

## What lets go
| You pick | What happens |
| --- | --- |
| A duct line, or any fitting on it | It lets go at both ends. Each end is left open where it is. |
| A tap, or a drop to a grille | Only that end lets go. |
| A VAV box | The ducts on its inlet and its discharge let go. |
| A unit | The ducts on it let go. |
| A diffuser or its flex | The flex comes off. The runout stays, open at its end. |
| A grille | Its collar and its drops let go. |
| A runout | The runout and its flex come off the branch. |

## Tips
- Heights stay put. A piece that lets go keeps its heights, and they show as "set by hand" from then on. **AlmostCAD Sets Heights** in PROPERTIES gives them back.
- A branch that lets go of its main ends at the side of the main, not inside it.
- A tee is not a connection you can part. The message says "A tee joins its ducts: delete it, or make it a tap, to part them".
- "That is not connected to anything" means there was nothing to part.
- To connect again, drag the open end onto something. See [Connectors](help:cad-guide-takeoff-connectors).

## Where it is
{{ui:TAKEOFF › MODIFY › EDIT}} · key {{key:D}} · right-click list and PROPERTIES buttons

{{show:takeoff.disconnect}}
