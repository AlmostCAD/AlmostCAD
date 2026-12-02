---
program: jdcad
area: DESIGN
kind: command
commands: [sm.bend]
keywords: [fold, brake, bend line, sketch line bend]
related: [cad-guide-sheet-metal-basics, cad-sm-flange, cad-sm-rules]
order: 50
---
# Bend

Bend folds a flat piece of sheet along a line you sketched on it.

## How to use it
1. Sketch a line on the flat face where the bend goes. Finish the sketch.
2. Click **Bend**.
3. Click the sheet **Face**, then click the sketch line (**Bend Line**).
4. Type the **Bend Angle** and pick what the line stands for in **Bend Line Is**.
5. Use **Flip Side** and **Flip Direction** until the preview folds the way you want. Click OK.

## Options
| Option | What it does |
| --- | --- |
| Face | The sheet face to bend. |
| Bend Line | A sketch line on that face. |
| Bend Angle | Starts at 90 deg. |
| Bend Line Is | **Centerline of bend**, **Start of bend** or **End of bend**. |
| Flip Side (which side moves) | Swaps which half of the sheet swings up. |
| Flip Direction | Folds the other way (up or down). |
| Custom Bend Radius | Tick it to type a **Bend Radius**. Off means the rule's radius. |

## Tips
- The bend uses the rule of the sheet body.
- The sketch hides after the bend when Preferences has "Auto hide sketch on feature creation" ticked.

## Where it is
{{ui:DESIGN › SHEET METAL › MODIFY}}

{{show:sm.bend}}
