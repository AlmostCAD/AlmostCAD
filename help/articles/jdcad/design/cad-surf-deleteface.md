---
program: jdcad
area: DESIGN
kind: command
commands: [surf.deleteFace]
keywords: [remove face, heal, open body]
related: [cad-guide-surfaces, cad-surf-patch]
order: 416
---

# Delete Face

Delete Face takes faces off a body. With Heal the opening is closed again; without it the body is left open as a surface.

## How to use it
1. Click **Delete Face** under **MODIFY** in the SURFACE tab.
2. Click the faces.
3. Tick **Heal** to close the opening.
4. Click **OK**.

## Options
- **Faces**: the faces to take off.
- **Heal**: on: an opening that lies in one plane is closed flat; any other is filled by a patch tangent to the faces round it, and a solid stays a solid. Off: the body becomes a surface body with the opening left open.

## Tips
- When Heal cannot close the body, the step says so: delete without Heal, then [Patch](cmd:surf.patch) the opening.

## Where it is
{{ui:DESIGN › SURFACE › MODIFY}} (open the menu under the group name)

{{show:surf.deleteFace}}
