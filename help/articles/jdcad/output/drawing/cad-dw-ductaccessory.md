---
program: jdcad
area: DRAWING
kind: command
commands: [dw.ductAccessory]
keywords: [add accessory, add damper, volume damper, vd, access door, splitter, fire damper, damper on the sheet, damper here]
related: [cad-guide-fix-duct-on-sheet, cad-dw-ductsplit, cad-guide-duct-labels]
order: 29
---
# Add Accessory

Puts a damper or another accessory in a straight duct of the takeoff where you click on a shop drawing's duct plan.

## How to use it
1. Open a design with its takeoff, then a shop drawing sheet with a duct plan.
2. Click **Add Accessory**. The hint says "Click on a straight duct where the damper goes (Esc stops; its Type changes it after)".
3. Click a straight where it goes.
4. When the duct can take more than one kind, a list opens where you clicked. Pick one. The list is what that duct shape takes: for rectangular duct, dampers, an access door, a splitter, a fire damper and more. When there is only one, it goes in at once.

The accessory is put in and picked. PROPERTIES shows it; its **Type** changes it.

## Good to know
- A volume damper goes in the joint of straight it falls in. It has no length of its own.
- Putting it in is one step in Undo. The sheet labels it (VD, FD and so on).
- **Esc** stops it.
- You can also right-click a straight and choose **Add Volume Damper Here** or **Add Accessory Here**.

## Where it is
{{ui:DRAWING › DRAWING › MODIFY}} (in the group's menu), and a straight's right-click menu on the plan

{{show:dw.ductAccessory}}
