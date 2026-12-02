---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.fill]
keywords: [fill between two ends, fill between 2 ends, f2e, join two ends, connect two ducts, close a gap, duct between ends]
related: [cad-guide-takeoff-draw, cad-takeoff-duct, cad-takeoff-extend, cad-guide-takeoff-connectors, cad-dw-fill]
order: 255
---
# Fill Between Two Ends

Joins two open duct ends with duct. Its keys are F2E.

## How to use it
1. Click **Fill Between Two Ends** in the DUCT menu. Every open or capped end shows an orange ring with a +. Pick one of those.
2. Click the first end.
3. Point at the end to join it to. The duct that would join them is shown.
4. Click it. The two duct lines are now one.

## What it makes
- Ends in line: a straight, or a jog of two elbows when they are side by side, the same as dragging one end onto the other.
- Ends whose lines cross: one elbow where they cross.
- Anything else: square turns round to it, the fewest it takes, with a straight off each end and room between the turns.
- The new duct is the size of the first end. Where the second end is another size, the transition goes in by itself.

## Tips
- With one end picked, it starts from that end. Right-click an end for **Fill Between Two Ends** too.
- **Backspace** lets go of the first end. **Esc** stops.
- It works on a shop drawing's duct plan too: [Fill Between Two Ends](cmd:dw.fill), keys F2E.

## Where it is
{{ui:TAKEOFF › MODIFY › DUCT}} (in the menu) · right-click list

{{show:takeoff.fill}}
