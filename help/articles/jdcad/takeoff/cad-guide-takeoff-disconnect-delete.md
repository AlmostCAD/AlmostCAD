---
program: jdcad
area: TAKEOFF
kind: guide
commands: []
keywords: [unhook, remove duct, false duct, duplicate duct, copy paste duct, flex back, take flex off, runout, undo delete, let go]
related: [cad-takeoff-disconnect, cad-takeoff-delete, cad-takeoff-copy, cad-takeoff-paste, cad-takeoff-copymove, cad-guide-takeoff-connectors, cad-guide-takeoff-corrections]
order: 120
---
# Disconnect, copy and paste, delete, and Flex Back

These four jobs change what is in the takeoff without drawing. Each one is a single step in Undo.

## Which one do I want?
| You want to | Use |
| --- | --- |
| Part a duct from what it is connected to, and keep it | [Disconnect](cmd:takeoff.disconnect) |
| Take something out | [Delete](cmd:takeoff.delete) |
| Take a flex off but keep the runout | Pick the flex, then Delete |
| Put that flex back | **Flex Back** |
| Make another like it | [Copy](cmd:takeoff.copy) and [Paste](cmd:takeoff.paste) |

## Disconnect
1. Pick the piece. {{key:Tab}} picks the whole line. See [Pick and drag](help:cad-guide-takeoff-pick).
2. Press {{key:D}} or click **Disconnect**.
3. A message says what let go, for example "Disconnected D-1 from R-2".

Nothing is deleted and nothing moves. Each end is left open where it is.
- A duct line lets go at both ends. A tap, or a drop to a grille, lets go at that end only.
- A box lets go of the ducts on its inlet and discharge.
- A diffuser or its flex: the flex comes off, and the runout stays, open at its end.

Heights stay put. A piece that lets go keeps its heights, and they show as "set by hand". **AlmostCAD Sets Heights** in PROPERTIES gives them back.

A tee cannot be parted. The message says "A tee joins its ducts: delete it, or make it a tap, to part them".

To connect again, drag the open end onto something. See [Connectors](help:cad-guide-takeoff-connectors).

## Delete
1. Pick what to take out.
2. Press {{key:Delete}} or click **Delete**.

What happens depends on what you picked:
- A fitting (elbow, transition, offset, damper, cap) leaves. The duct on each side stays, with an open end.
- A whole line goes. Branches tapped on it are left with open ends.
- A diffuser or grille goes with its runout and flex.
- A VAV box goes. The ducts on it are left open.
- A tee has to be deleted on its own.
- A joint cannot be deleted. It goes with the straight it is on.
- Two pieces of one line deleted together, such as an elbow and the straight after it: what is left between them, 5 ft or less, goes too. A transition between them does not stay behind as a line of its own.

Deleted pieces do not go to AlmostCAM, and they are counted in [Engine Corrections](help:cad-guide-takeoff-corrections). A false duct you delete is a good thing to teach the engine.

## Take a flex off, and put it back
1. Pick the flex. Press {{key:Delete}}. Only the flex comes off. The runout stays, open at its end.
2. To put it back, pick the diffuser or grille and click **Flex Back** in PROPERTIES.
3. **Take Runout Off** takes the runout and the flex both off the branch. The device is left unfed.

## Copy and paste
1. Pick a duct line, or several. A fitting copies its whole line.
2. Press {{key:Ctrl+C}}. The message says "Ctrl+V pastes it where you point".
3. Press {{key:Ctrl+V}}. The copies follow the pointer.
4. Click where they go. {{key:Enter}} puts them where they are. {{key:Esc}} stops.
5. The new lines are picked and named after the old with "-copy".

Copy takes duct lines only. Boxes and air devices come from the takeoff. The copies come in unconnected, so drag their ends onto a duct. To copy and move in one go, use [Move, rotate and copy and move](help:cad-guide-takeoff-move-rotate).

## If you made a mistake
{{key:Ctrl+Z}} undoes the last step. {{key:Ctrl+Y}} does it again.
