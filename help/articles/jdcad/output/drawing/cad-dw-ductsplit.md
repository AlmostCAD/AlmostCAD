---
program: jdcad
area: DRAWING
kind: command
commands: [dw.ductSplit]
keywords: [split duct, split element, sl, cut a straight, joint, change size at, change height at, split here]
related: [cad-guide-fix-duct-on-sheet, cad-dw-ductaccessory, cad-guide-duct-labels]
order: 28
---
# Split Duct

Splits a straight duct of the takeoff where you click on a shop drawing's duct plan. The split is a joint where you can then change the duct's size or height. Its keys are SL.

## How to use it
1. Open a design with its takeoff, then a shop drawing sheet with a duct plan.
2. Click **Split Duct**, or type **SL**. The hint says "Click on a straight duct where it splits (Esc stops)".
3. Point at a straight. An orange mark across the duct shows where it would split.
4. Click. The straight is split there, and the tool ends. Nothing is left picked.

## Good to know
- Only a straight splits. A click on a fitting or on nothing says "Click on a straight duct".
- A split closer than 6" to either end of the straight is refused: "Too close to the end of the straight to split there (6" at least from each end)".
- Splitting is one step in Undo. TAKEOFF, the labels and the piece numbers follow.
- **Esc** stops it.
- You can also right-click the straight and choose **Split Here**.

## Where it is
{{ui:DRAWING › DRAWING › MODIFY}} (in the group's menu), the keys SL, and a straight's right-click menu on the plan (Split Here)

{{show:dw.ductSplit}}
