---
program: jdcad
area: DRAWING
kind: command
commands: [dv.cropView]
keywords: [crop view, crop, clip a view, part of a view, boundary]
related: [cad-guide-shop-symbols, cad-dv-break, cad-dv-detail]
order: 162
---
# Crop View

Crop View shows only the part of a view inside a shape you draw on it.

## How to use it
1. Open the **CREATE** menu and click **Crop View**.
2. Click the view (or pick it first).
3. Pick the **Shape** and draw it on the view:
   - **Rectangle**: click one corner, then the other.
   - **Circle**: click the center, then a point for the radius.
   - **Outline**: click its corners; click the first corner again, press {{key:Enter}} or click **OK** to close it.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Shape | **Rectangle**, **Circle** or **Outline**. |
| Show Boundary | Draws the crop's outline as a dashed line. |

## Good to know
- To crop a duct plan, use **Crop Duct Plan** in the MODIFY menu.
- **Edit** on the view: untick **Keep** on the Crop row to show the whole view again, or change **Show Boundary**.
- Hatching of a section is cut along the crop when the shape is a rectangle, a circle or an outline with no inside corners.

## Where it is
{{ui:DRAWING › DRAWING › CREATE}}, in the menu

{{show:dv.cropView}}
