---
program: jdcad
area: BUILDING
kind: command
commands: [building.wall]
keywords: [wall, partition, draw walls, chain, type a length, location line, top constraint, face in, face out]
related: [cad-guide-building-draw, cad-building-wallrect, cad-building-wallpick, cad-building-door]
order: 193
---
# Wall

Draws walls on the level's plan: click each corner, or type a length and press Enter.

## How to use it
1. Click {{ui:BUILDING › DRAW › WALL}}, or type {{key:W}} then {{key:A}}.
2. In the window **WALL** pick the **Type**, the **Height** (**Up to** a level, or **Unconnected**), the **Location Line** and a **Fire Rating** if the wall has one.
3. Click where the wall starts, then each corner. To use a length, type it (for example 12'6), press {{key:Tab}} to type an angle if you want one, and press {{key:Enter}}.
4. Press {{key:Enter}} to end the run, or click the first point to close it. {{key:Esc}} takes the run back, and again leaves the tool.

## Options
| Option | What it does |
| --- | --- |
| Type | The wall type. Comes from the building's types: a new building has starter types; add your own in [Types…](cmd:building.types). |
| Height | **Up to Level 2** ties the top to the level above (the top constraint). **Unconnected** gives the wall its own height. |
| Unconnected Height | Shows for Unconnected. 10 ft to start. |
| Location Line | **Center**, **Face Out** or **Face In**: which part of the wall sits on the line you draw. Walls drawn clockwise have Face Out outside. |
| Fire Rating | For example 1 HR or 2 HR. Empty is none. |
| Chain | On, each corner starts the next wall. |

## Tips
- Near level or plumb, the line comes onto it by itself (about 10 pixels, and no more than 12 degrees off) unless something else snapped first. It turns red and a **Horizontal** symbol shows beside it, with a dashed red line running on past the pointer; plumb is green with a **Vertical** symbol. A turn of exactly 90° from the wall before shows the **Perpendicular** symbol. The **Length** box sits on a dimension beside the line and the **Angle** box on an arc from the right. The angle is 0 to 180; an angle you type goes on the side the pointer is on. Hold {{key:Alt}} to turn this off.
- The pointer snaps to wall ends, wall faces, grid lines and, when a sheet is under the plan, to the sheet's lines. {{key:Shift}} keeps it straight and {{key:Alt}} turns snapping off.
- The run is one step in Undo, and the corners are joined.
- Click **OK** in the window to end the run and leave the tool.

## Where it is
{{ui:BUILDING › DRAW › WALL}} · key {{key:W}} {{key:A}}

{{show:building.wall}}
