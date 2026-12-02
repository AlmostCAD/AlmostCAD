---
program: jdcad
area: DRAWING
kind: command
commands: [dw.branch]
keywords: [add branch, new branch, tap a branch, branch off a main, branch on the sheet, add branch here]
related: [cad-guide-draw-duct-on-sheet, cad-dw-duct, cad-takeoff-branch]
order: 37
---
# Add Branch

Taps a new branch on a straight on a shop drawing's duct plan, and you draw where it runs. It is TAKEOFF's [Add Branch](cmd:takeoff.branch), working on the sheet.

## How to use it
1. Click **Add Branch**.
2. Click on the straight where the branch taps on.
3. Click where the branch runs, and each turn. You can type a length and press **Enter** for a turn.
4. Press **Enter** to finish. The new branch is picked.

## Good to know
- Right-click a straight and choose **Add Branch Here** to start the branch where you right-clicked.
- The branch starts as a round duct about half the main's width, no bigger than the main's depth, and at least 6". Change its size in PROPERTIES.
- It is one step in Undo.

## Where it is
{{ui:DRAWING › DUCT › EDIT}} · a straight's right-click (Add Branch Here)

{{show:dw.branch}}
