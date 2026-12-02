---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.save]
keywords: [save json, keep my edits, save work, store takeoff, export takeoff file]
related: [cad-guide-takeoff-send, cad-takeoff-opentakeoff, cad-guide-takeoff-corrections]
order: 120
---
# Save Takeoff…

Saves the takeoff with all your edits as a .json file. **Open Takeoff…** opens it again with the heights and fittings as you left them.

## How to use it
1. Click **Save Takeoff…**.
2. Pick where to save. The file name starts as "<takeoff name> takeoff.json".
3. A message says "Takeoff saved" with the path.

## Tips
- The file also keeps what the engine first read. That lets **Engine Corrections…** work later, even from another day. See [Engine corrections](help:cad-guide-takeoff-corrections).
- Your design file keeps the takeoff too, but a .json is handy to hand to someone else or to keep a version before big changes.
- If the save fails, a message says "The takeoff was not saved" and why.

## Where it is
{{ui:TAKEOFF › BUILD › SEND}}

{{show:takeoff.save}}
