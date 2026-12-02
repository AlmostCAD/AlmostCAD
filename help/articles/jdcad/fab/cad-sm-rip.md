---
program: jdcad
area: DESIGN
kind: command
commands: [sm.rip]
keywords: [corner gap, open corner, cut corner, seam, break corner]
related: [cad-guide-sheet-metal-basics, cad-sm-convert, cad-sm-unfold, cad-sm-flat]
order: 80
---
# Rip

Rip cuts a gap along a corner edge where two walls meet, so the walls can unfold.

## How to use it
1. Click **Rip**.
2. Click the corner **Edges** where walls meet ("Select corner edges where walls meet").
3. Type the **Gap**. It starts at 1/16 in.
4. Click OK.

## Tips
- A box or any closed shape needs a rip at the corners before it will flatten. Without one, the flat pattern says "A closed (360°) bend needs a rip before it can be flattened".
- Rip the corners before you run [Convert to Sheet Metal](cmd:sm.convert) on a solid box. Convert adds corner reliefs where two bends meet.
- If an edge you picked is gone after you change an earlier step, the other edges are ripped and the step turns yellow. See [When a step turns yellow or red](help:cad-guide-timeline-warnings).

## Where it is
{{ui:DESIGN › SHEET METAL › MODIFY}}

{{show:sm.rip}}
