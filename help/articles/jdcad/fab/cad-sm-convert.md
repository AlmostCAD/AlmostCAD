---
program: jdcad
area: DESIGN
kind: command
commands: [sm.convert]
keywords: [solid to sheet metal, shell to sheet, make sheet metal from body]
related: [cad-guide-sheet-metal-basics, cad-sm-rip, cad-sm-rules, cad-sm-flat]
order: 90
---
# Convert to Sheet Metal

Convert to Sheet Metal turns an ordinary body of even thickness into a sheet metal body, so it can be unfolded.

## How to use it
1. Click **Convert to Sheet Metal**.
2. Click one of the body's two broad flat faces ("Select a planar face of a uniform-thickness body"). The thickness is measured through the face you click.
3. Pick the **Rule**.
4. Click OK.

Sharp edges become bends. The inside radius is the rule's radius and the outside radius is that plus the thickness. Corner reliefs are added where two bends meet.

## Tips
- Rip closed corners first with [Rip](cmd:sm.rip).
- If the body's thickness doesn't match the rule, AlmostCAD warns you and uses the body's thickness. Pick the rule that matches the metal.
- Only a body with even thickness converts.
- Click a broad face, not an end or a side. Measured through an end or a side face, the body is as thick as the part is wide, so AlmostCAD stops and asks you to pick one of the sheet's two broad faces.

## Where it is
{{ui:DESIGN › SHEET METAL › MODIFY}}

{{show:sm.convert}}
