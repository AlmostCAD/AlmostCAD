---
program: jdvector
area: Object menu
kind: command
commands: [object.shear]
keywords: [shear, slant, skew, lean]
related: [vec-guide-transform, vec-object-transformagain]
order: 267
---
# Shear

Slants the selected objects by an angle, along a horizontal, vertical or tilted axis.

## How to use it
1. Select the objects.
2. Pick {{ui:Object › Transform › Shear}}.
3. In the **SHEAR** window type the **Shear angle**. It starts at 30.
4. Choose the axis: **Horizontal axis (the top slides sideways, the height stays)**, **Vertical axis (the sides slide up or down, the width stays)** or **Angle**. Horizontal is the first choice. For Angle, type the **Angle of the axis**.
5. Pick the **Reference point**; the axis goes through it. It starts on the Properties panel's point, Center at first. Click **OK**, or **Copy** to slant a copy.

## Tips
- On a horizontal axis a positive angle leans the top to the right.
- The shear angle must be less than 90 degrees either way, and 0 is refused.
- The **Preview** box shows the result before you click OK.
- It is grayed out when nothing is selected.

## Where it is
{{ui:Object › Transform › Shear}}

{{show:object.shear}}
