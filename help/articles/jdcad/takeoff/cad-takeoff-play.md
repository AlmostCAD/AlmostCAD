---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.play]
keywords: [replay, animate build, start reading, run takeoff, pause, play button, build takeoff]
related: [cad-guide-takeoff-build, cad-takeoff-step, cad-takeoff-all, cad-takeoff-restart]
order: 60
---
# Play

Reads the takeoff item by item and builds each one in 3D. The checks run as it goes.

## How to use it
1. Open a takeoff. It starts playing by itself.
2. To pause, click **Play** again (the button says **Pause** while it plays), or press {{key:Space}}.
3. Press {{key:Space}} again to go on.
4. Pick the speed in the TAKEOFF panel: **1x** (real speed), **4x** or **16x**.

## Options
| Option | What it does |
| --- | --- |
| 1x, 4x, 16x | How fast the items are built. |
| {{key:Esc}} | Pauses a running build. |

## Tips
- The panel title says "TAKEOFF · READING" while it plays. A line under the buttons says which item is being read, or "paused" or "done".
- The list in the panel marks each built item. Click one that is not built yet to read up to it.
- When it stops, the checks run once more. See [Find and fix problems](help:cad-guide-takeoff-checks).
- Stopping the build is one step in Undo, and so is each Step, Build All and Reset.

## Where it is
{{ui:TAKEOFF › BUILD › ENGINE}} · key {{key:Space}}

{{show:takeoff.play}}
