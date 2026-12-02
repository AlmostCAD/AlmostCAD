---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.delete]
keywords: [remove duct, erase, take out, kill line, false duct, remove flex, remove fitting]
related: [cad-guide-takeoff-disconnect-delete, cad-takeoff-disconnect, cad-guide-takeoff-corrections]
order: 190
---
# Delete

Deletes what is picked.

## How to use it
1. Pick what to delete.
2. Click **Delete** or press {{key:Delete}}.

## What happens
| You pick | What happens |
| --- | --- |
| A fitting (elbow, transition, offset, damper, cap) | It leaves. The duct on each side stays, with an open end. |
| A whole duct line | The line goes. Branches tapped on it are left with open ends. A diffuser it fed is left unfed. |
| A flex | Only the flex comes off. The runout stays, open at its end. Use **Flex Back** to put it back. |
| A runout | The runout and its flex come off. |
| A diffuser or grille | It goes, with its runout and flex. |
| A VAV box | It goes. The ducts on it are left open. |
| A tee | A tee has to be deleted on its own, one at a time. |

## Tips
- A joint cannot be deleted. It goes with the straight it is on.
- Deleted pieces are not sent to AlmostCAM, and they count in [Engine Corrections](cmd:takeoff.corrections).
- It is one step in Undo.
- If you only want to part a duct from what it is connected to, use [Disconnect](cmd:takeoff.disconnect) instead.

## Where it is
{{ui:TAKEOFF › MODIFY › EDIT}} · key {{key:Delete}} · right-click list

{{show:takeoff.delete}}
