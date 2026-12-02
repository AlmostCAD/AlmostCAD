---
program: jdcad
area: DRAWING
kind: command
commands: [dw.detailCoarse, dw.detailMedium, dw.detailFine]
keywords: [detail level, single line, double line, single line duct, overall plan, coarse, medium, fine, liner, lined duct, duct liner, show liner, one line duct, centerline duct]
related: [cad-dv-plan, cad-dw-temphide, cad-dw-thinlines, cad-dw-settings, cad-drawing-edititem]
order: 74
---
# Detail Level

Sets how a shop drawing's duct plan draws the duct: single line, double line, or double line with a lined duct's liner. It has three levels.

| Level | Draws the duct |
| --- | --- |
| **Coarse** | Single line: each duct line by its center line, for overall plans. Joints are not drawn. End caps, dampers and risers keep their marks. |
| **Medium** | Double line to scale, with its joints and fittings. A new duct plan starts here. |
| **Fine** | Double line, and a lined duct's liner as a dashed line inside each wall, set in from the wall as far as the liner is thick. |

## How to use it
1. Open a shop drawing sheet with a duct plan. To set one plan of several, click it where there is no duct to pick it.
2. Click **Detail Level** on the sheet's nav bar at the bottom (beside the sunglasses) and choose **Detail Level: Coarse**, **Detail Level: Medium** or **Detail Level: Fine**. They are also in the {{ui:DRAWING › DUCT › VIEW}} group's menu.
3. The duct plans picked change, or every duct plan on the sheet when none is picked. The level they are at has a tick in the menu. When they are at different levels, none is ticked.

You can also right-click a duct plan, or a piece of duct on it (under **Duct plan**), and choose **Detail Level**, or set it in the plan's [Edit](cmd:drawing.editItem) window. These change only that plan.

## Single line (Coarse)
- A branch's line runs on to its main's center line.
- A duct passing under another is broken where it crosses, not dashed.
- Air devices, boxes and units are drawn as they are.
- The labels go beside the line, and the architecture behind shows up to just beside it.
- Dimensions snap to the duct's center line, not its walls.
- A piece you point at or pick is lit single line too.

## Good to know
- Each change is one step in Undo.
- Each duct plan keeps its own level, and it prints and goes into the PDF and the DXF as it shows. The liner goes on its own layer, DUCT-LINER.
- Fine draws a liner only on duct set to **Lined** (the **Wall** row in TAKEOFF's PROPERTIES). Duct on single wall or double wall shows no liner, and neither does a duct too small for its liner.
- A new duct plan starts at Medium, whatever the other plans are at.
- The title block's key plan has its own choice, single line or double line, in [Document Settings](cmd:dw.settings).

## Where it is
The sheet's nav bar, {{ui:DRAWING › DUCT › VIEW}} (in the group's menu), and a duct plan's right-click menu

{{show:dw.detailCoarse}}
