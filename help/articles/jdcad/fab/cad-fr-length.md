---
program: jdcad
area: DESIGN
kind: command
commands: [fr.length]
keywords: [extend member, shorten member, change length, stretch]
related: [cad-guide-steel-frames, cad-fr-trimface, cad-fr-cutlist]
order: 80
---
# Lengthen/Shorten

Lengthen/Shorten changes a member's length at one or both ends. Mitered and trimmed ends keep their shape.

## How to use it
1. Click **Lengthen/Shorten**.
2. Click the members, near the end you want to change ("Pick members near the end to change").
3. Pick the **End**: **End nearest the pick**, **Start**, **End** or **Both ends**.
4. Type the **Distance**. Positive lengthens, negative shortens. Starts at 1 in.
5. Click OK.

## Tips
- The new length shows in the [Cut List](cmd:fr.cutlist) right away.
- You can also set length with **Extend Start** and **Extend End** in [Insert Frame](cmd:fr.insert).

## Where it is
{{ui:DESIGN › STEEL › MODIFY}}

{{show:fr.length}}
