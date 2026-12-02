---
program: jdcad
area: DRAWING
kind: command
commands: [dv.exploded]
keywords: [exploded view, explode, assembly view, trails, pulled apart]
related: [cad-guide-shop-symbols, cad-dv-base]
order: 163
---
# Exploded View

Exploded View places a view of the design pulled apart as its Explode sets it, with trails from each part back to where it goes.

## How to use it
1. Set up the exploded arrangement first with **Explode** in DESIGN. The command is grayed until the design has one.
2. Open the **CREATE** menu and click **Exploded View**.
3. Set the options and click on the sheet to place the view. Click again to move it.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Orientation | Which way it looks. Starts at **Iso Top Right**. |
| Style | **Visible + hidden** or **Visible**. |
| Scale | Starts at the scale that fits the view in half the sheet. |
| Trails | Dashed lines from each part to where it goes. |
| Label | Starts at EXPLODED VIEW. |

## Good to know
- The view follows the design's arrangement: change it with Explode and the drawing shows the change.
- Balloons and a parts list work on it as on any base view.

## Where it is
{{ui:DRAWING › DRAWING › CREATE}}, in the menu

{{show:dv.exploded}}
