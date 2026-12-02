---
program: jdcad
area: DESIGN
kind: command
commands: [sk.mirror]
keywords: [mirror sketch, flip, symmetric copy, reflect]
related: [cad-sk-c-symmetric, cad-mirror, cad-sk-patterncirc]
order: 125
---
# Mirror (sketch)

Sketch Mirror makes a mirror copy of sketch curves across a line.

## How to use it
1. In a sketch, open the menu under **CREATE** and click **Mirror**. The prompt reads "Select the objects to mirror, then click the mirror line".
2. Click each curve to mirror. Each click adds to the selection.
3. Click the line to mirror across. It must be a line you did not select as one of the objects. A construction line works well.
4. The mirror copy appears and the tool ends.

## Tips
- Draw the mirror line as a construction line first. Press {{key:X}} on a line to turn it into one.
- The copy stays tied to the original with symmetry constraints. If you change the original, the copy follows.
- To mirror a solid body instead of a sketch, use [Mirror](cmd:mirror) in the SOLID tab.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.mirror}}
