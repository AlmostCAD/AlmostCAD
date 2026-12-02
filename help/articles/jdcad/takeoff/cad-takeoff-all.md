---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.all]
keywords: [build everything, finish reading, skip to end, read all, complete]
related: [cad-guide-takeoff-build, cad-takeoff-play, cad-takeoff-restart, cad-takeoff-jductcam]
order: 80
---
# Build All

Builds the whole takeoff at once.

## How to use it
1. Click **Build All** or press {{key:End}}.
2. Every item is built. The panel says "N of N items built".
3. The checks run. Look at the problem count in the panel.

## Tips
- Send to AlmostCAM and Export Takeoff List only take what is built. Run Build All before them.
- Most checks wait until everything is built, because a duct can end on something that has not come in yet.
- It is one step in Undo.

## Where it is
{{ui:TAKEOFF › BUILD › ENGINE}} · key {{key:End}}

{{show:takeoff.all}}
