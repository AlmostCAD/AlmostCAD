---
program: jdcad
area: DESIGN
kind: command
commands: [fr.miter]
keywords: [miter cut, mitre, 45 cut, corner cut]
related: [cad-guide-steel-frames, cad-fr-insert, cad-fr-trimto, cad-fr-cutlist]
order: 40
---
# Miter

Miter cuts the corner where two members meet, so the ends fit together at the angle between them.

## How to use it
1. Click **Miter**.
2. Click the two members of the corner ("Select the two members of a corner").
3. Type a **Gap** if you want one between the cut ends. Starts at 0.
4. Click OK.

## Tips
- [Insert Frame](cmd:fr.insert) can already miter the corners when you place the members (its **Corners** option). Use Miter to fix one corner later.
- The angles of the cuts show in the **End 1** and **End 2** columns of the [Cut List](cmd:fr.cutlist).
- Only members made by Insert Frame can be mitered.

## Where it is
{{ui:DESIGN › STEEL › MODIFY}}

{{show:fr.miter}}
