---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.modelPlacement]
keywords: [model placement, line up models, align models, base point, project base point, shared coordinates, elevation, move, turn, rotate, offset, survey point]
related: [cad-takeoff-loadmodel, cad-takeoff-ifc, cad-guide-takeoff-coordinate, cad-takeoff-clashcheck]
order: 114
---
# Model Placement…

Sets where the takeoff's plan is in the project. The other trades' models land on the takeoff by it, and [Export IFC…](cmd:takeoff.ifc) places the duct by it, so the models and the exported duct line up with each other.

## How to use it
1. Click {{ui:TAKEOFF › CHECK › COORDINATE}}, then **Model Placement…** in the group's menu. You can also right-click the browser's **Models** folder or a model.
2. Set the rows (below), then click **OK**. Pressing {{key:Enter}} in a box does the same.
3. The models move with it, and a message says so. The change is one step in Undo.

## The window
| Row | What it does |
| --- | --- |
| Elevation | The level's floor above the project's zero. The takeoff's heights are measured from that floor. |
| Move X, Move Y | How far the takeoff's plan moves in the project, along its X (east) and Y (north), after it turns. |
| Move Z | How far the duct moves up, over the level's elevation. |
| Turn | How far the plan turns about its 0,0 before it moves, in degrees counter-clockwise seen from above. |

A length or a turn the box cannot read is marked red, and the window stays open.

## Good to know
- It is the same placement as Export IFC's: the Elevation, Move and Turn rows of **EXPORT IFC** show what you set here, and a file exported with other values sets them here.
- A takeoff opened from an IFC model ([Open Takeoff…](cmd:takeoff.openTakeoff)) starts on its own level, at that level's height, so models from the same project line up from the start.
- A takeoff read off a PDF sheet usually starts at 0, and its plan's 0,0 is not the project's. To line it up, find a point you can see in both, such as where two grid lines cross. **Move X** is how far east the project has that point from where the takeoff has it, and **Move Y** how far north.
- Double-click a model's row in the browser to see all of it.

## Where it is
{{ui:TAKEOFF › CHECK › COORDINATE}}

{{show:takeoff.modelPlacement}}
