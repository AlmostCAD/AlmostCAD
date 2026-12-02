---
program: jdcad
area: DESIGN
kind: command
commands: [interference]
keywords: [interference, clash, overlap, parts running into each other, collision check, coincident faces]
related: [cad-fab-check, cad-motion-crash, cad-guide-moving-parts]
order: 78
---
# Interference

Interference finds the parts that overlap: each pair with the volume of solid in solid, shown in red in the canvas.

## How to use it
1. Click **Interference** (open the menu under **INSPECT**).
2. Click the parts to check. A part in a component picks its whole component, and that component's own bodies are checked against each other too.
3. Tick **Include Coincident Faces** to also list parts that only touch face to face.
4. Click **Compute**.

## The INTERFERENCE window
- The top line counts the interferences, the pairs touching (with Include Coincident Faces) and the pairs checked.
- Each row names the two parts and the overlap in cubic inches; touching pairs read "touches". When two parts in the list have the same name (in two components), each one shows its component after its name, like "Body1 (Skid:1)".
- The overlaps show in red in the canvas while the window is open. Click a row to pick its two parts and light its overlap; double-click to zoom to it.
- **Export CSV…** saves the list, with the component each part is in. **Re-check** works it out again with the parts as they are now. **Close** takes the red solids away.

## Good to know
- Pick at least two bodies, or a component with two or more.
- It looks at the parts where they stand now. To find parts that run into each other while they move, use [Crash Check](cmd:motion.crash).

## Where it is
{{ui:DESIGN › SOLID › INSPECT}}

{{show:interference}}
