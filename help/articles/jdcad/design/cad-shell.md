---
program: jdcad
area: DESIGN
kind: command
commands: [shell]
keywords: [hollow, hollow out, wall thickness, box with open top, thin wall, enclosure]
related: [cad-fillet, cad-combine]
order: 43
---
# Shell

Shell hollows out a solid and leaves walls of the thickness you set. Pick a face to leave it open.

## How to use it
1. Click **Shell**.
2. Click the faces to remove in the **Faces/Body** box. Or pick the whole body to hollow it closed.
3. Set the **Inside Thickness**. It starts at 0.0598 in.
4. Pick the **Direction**: **Inside** or **Outside**.
5. Click **OK**.

## Tips
- 0.0598 in is 16 gauge sheet steel. Type a different thickness if you need one.
- **Direction** sets which side of the old surface the wall is built on: **Inside** or **Outside**.
- The shell stays a solid body. For real sheet metal with bends, use the SHEET METAL tab.

## Where it is
{{ui:DESIGN › SOLID › MODIFY}}

{{show:shell}}
