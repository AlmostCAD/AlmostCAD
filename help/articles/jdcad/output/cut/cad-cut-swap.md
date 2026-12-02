---
program: jdcad
area: CUT
kind: command
commands: [cut.swap]
keywords: [exchange parts, switch parts, manual nesting]
related: [cad-guide-cut-nesting, cad-cut-rotate]
order: 41
---
# Swap Parts

Swap Parts puts each of two picked parts where the other one is, each keeping its own turn.

## How to use it
1. Click a part on a sheet, then {{key:Shift}}+click the second. Both must be in the same nest; they may be on different sheets.
2. Click {{ui:CUT > NEST > ARRANGE > Swap Parts}}, or **Swap Parts** in the NEST panel.

If either part would not stand clear in its new place (the part gap, the edge margin), nothing moves and it says which part and why. The swap is one Undo step.
