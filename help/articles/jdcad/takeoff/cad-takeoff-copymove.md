---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.copyMove]
keywords: [copy and move, duplicate and move, offset copy, array]
related: [cad-takeoff-copy, cad-takeoff-paste, cad-takeoff-move]
order: 170
---
# Copy and Move

Copies the picked duct lines and moves the copies in one go.

## How to use it
1. Pick whole duct lines. {{key:Tab}} with the pointer over a fitting steps up to the whole line.
2. Press {{key:C}} or choose **Copy and Move** from the menu in the EDIT group.
3. The **COPY** window opens. Drag the arrows or type **X Distance**, **Y Distance** and **Z Distance**. **Z Angle** turns the copies.
4. Click **OK**.

## Tips
- The copies keep their sizes and heights. A branch copied without its main is left with an open end.
- It works on whole lines only. With a single fitting picked the message is "Copy takes whole duct lines: Tab picks a whole line".
- The lines are also kept for [Paste](cmd:takeoff.paste).
- The copies are picked when it is done.
- It is one step in Undo.

## Where it is
{{ui:TAKEOFF › MODIFY › EDIT}} (in the menu) · key {{key:C}} · right-click list

{{show:takeoff.copyMove}}
