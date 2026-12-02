---
program: jdcad
area: CUT
kind: command
commands: [cut.programs]
keywords: [cnc, g-code, gcode, nc, post, program, plasma program]
related: [cad-guide-cut-programs, cad-cut-machines, cad-cut-toolpath]
order: 61
---
# Write Programs

Write Programs writes each nested sheet's cutting program (.cnc) into a folder.

## How to use it
1. Click {{ui:CUT > PROGRAM > PROGRAMS > Write Programs}}, or right-click a nest in the browser and pick **Write Programs…**.
2. Pick the folder.
3. The toast says how many programs were saved and where.

Each file is named after the design, the material and thickness and the sheet's number, for example "Bench Job Galvanized steel 16 ga S1.cnc".

A nest that is out of date is refused: nest it again first. A nest for the laser table is refused until its post is chosen. In the web version each program is saved as a download.

What the program holds: see [Cutting programs for the plasma](help:cad-guide-cut-programs).
