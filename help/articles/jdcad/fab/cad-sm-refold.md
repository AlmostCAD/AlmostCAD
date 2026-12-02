---
program: jdcad
area: DESIGN
kind: command
commands: [sm.refold]
keywords: [fold back, put back, refold bends]
related: [cad-guide-sheet-metal-basics, cad-sm-unfold]
order: 70
---
# Refold

Refold folds an unfolded sheet metal body back up, carrying the cuts you made while it was flat.

## How to use it
1. Click **Refold**.
2. Leave **Bodies** empty to refold every unfolded body, or click the bodies you want.
3. Click OK.

The dialog says "Refolds the bends unfolded earlier in the timeline."

## Tips
- Refold only works on bodies you unfolded with [Unfold](cmd:sm.unfold) earlier in the timeline.
- Cuts made across a bend while the part was flat are mapped back onto the bend.

## Where it is
{{ui:DESIGN › SHEET METAL › MODIFY}}

{{show:sm.refold}}
