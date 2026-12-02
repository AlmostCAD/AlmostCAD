---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.generate]
keywords: [regenerate, calculate toolpath, compute]
related: [cad-guide-cam-milling, cad-guide-cam-turning]
order: 22
---
# Generate

Generate works out the toolpaths that are not up to date: the operations picked, or every operation of the setup that is not suppressed. Toolpaths are worked out in the background; they are not saved with the design and are worked out again after the design changes.

## How to use it
- Click {{ui:MANUFACTURE > MILLING > ACTIONS > Generate}}, or press {{key:Ctrl+G}} in MANUFACTURE.
- Right-click an operation or a setup in the browser and pick **Generate**.

Every toolpath is checked against the model as it is worked out: the tool's shape, less 0.002" all round, may not go into the part (a chamfer's leg, a thread, a spot mark wider than its hole and an engraving are the cuts asked for). A toolpath that goes in is an error that says how far and where (X Y Z): its row shows the error mark and the program check finds it too. The same warning for several holes is said once, with how many times.

An operation's row shows its time when it is generated, a warning mark when it is out of date or its generation had something to say, and an error mark when it could not be generated. The **TOOLPATH** panel tells the picked operation's tool, time, cutting and rapid lengths, moves and notes.
