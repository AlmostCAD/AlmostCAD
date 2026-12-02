---
program: jdcad
area: GENERATIVE DESIGN
kind: command
commands: [gen.mfg]
keywords: [additive, 3d print, milling, 2.5 axis, 3 axis, 2 axis cutting, plasma, laser, waterjet, overhang]
related: [cad-guide-generative-design]
order: 140
---
# Manufacturing

Manufacturing adds a way the part will be made. Each method makes its own outcomes (with each material).

## How to use it
1. Click **Manufacturing**.
2. Pick the **Method**:
   - **Unrestricted**: no limits; the most organic shape.
   - **Additive**: printed up along the **Direction** from a plate; nothing hangs out past the **Overhang Angle** (45° by default) from the plate.
   - **2.5-Axis Milling** and **3-Axis Milling**: machined from the **Tool Directions** with no undercut; nothing narrower than the **Minimum Tool Diameter**. 2.5-axis outcomes keep their flat floors (they are not smoothed).
   - **2-Axis Cutting**: a plate of the **Thickness** cut straight through along the **Direction** (plasma, laser, waterjet): the outcome is a flat profile, the same all the way through. The plate sits on the preserve geometry's low side.
3. Click **OK**.

## Good to know
- Double-click a method in the browser to change it; right-click to delete it.
- A 2-axis outcome exports as a sketch profile and as a DXF for the plasma table ([Export Outcome](cmd:gen.export)).
- Pick the **Tool Directions** from the top, top and bottom, front and back, left and right, or all six sides.

## Where it is
{{ui:GENERATIVE DESIGN › DEFINE › DESIGN CRITERIA}}

{{show:gen.mfg}}
