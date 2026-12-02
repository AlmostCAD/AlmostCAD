---
program: jdcad
area: DRAWING
kind: command
commands: [dw.selectAllInstances, dw.selectAllInstancesProject]
keywords: [select all instances, sa, select similar, select same, pick all the same size, every elbow, all diffusers of a type, all boxes, visible in view, in entire project, find all like this]
related: [cad-dw-ductmatch, cad-guide-fix-duct-on-sheet, cad-guide-modify-duct-on-sheet]
order: 42
---
# Select All Instances

Picks every piece like the one picked on a shop drawing's duct plan. Its keys are SA.

## How to use it
1. On a sheet with a duct plan, pick a piece: a straight, a fitting, an air device, a box or a unit.
2. Click **Select All Instances**, or type **SA**. Every piece like it that this sheet's duct plans show is picked. A note says how many, for example "6 picked: every 16×12 straight on this sheet".
3. To pick them in the whole takeoff, on this sheet or not, click **Select All Instances in the Takeoff** instead. On the right-click it is **In Entire Project**.

Then change them together in PROPERTIES. Size shows when all of them are straights, elbows, taps or whole lines, and the heights when all are duct pieces or boxes. An air device's type, CFM, face and neck show when all are air devices. You can also move, copy or delete them.

## What is "like it"
| You pick | It picks |
| --- | --- |
| A straight | The straights of the same size |
| An elbow | The elbows of the same size that turn the same angle |
| A transition or an offset | The ones between the same two sizes, either way round |
| An accessory | The accessories of the same type and size |
| Another fitting | The same kind of fitting of the same size |
| A whole duct line (Tab) | The lines with the same sizes, first to last |
| An air device | The air devices of the same type |
| A box | The boxes with the same inlet size. A dual duct box picks only dual duct boxes of that inlet. |
| A unit | The units of the same type |

## Good to know
- With more than one piece picked, it goes by the first one.
- **Select All Instances** is grey until a piece is picked.
- On this sheet means any piece that shows, even in part, on one of the sheet's duct plans. When none does, a note says "None of them shows on this sheet".
- An air device's runout has none to pick: "That has no instances to pick".
- What is picked on the sheet is picked in TAKEOFF too.

## Where it is
{{ui:DRAWING › DUCT › MODIFY}} (in the group's menu), the keys SA, and a piece's right-click menu on the plan: **Select All Instances**, then **Visible in View** or **In Entire Project**

{{show:dw.selectAllInstances}}
