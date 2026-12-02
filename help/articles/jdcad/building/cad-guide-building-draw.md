---
program: jdcad
area: BUILDING
kind: guide
commands: [building.new, building.level, building.gridLine, building.wall, building.wallRect, building.wallPick, building.door, building.window, building.floor, building.floorRoom, building.ceilingRoom, building.ceiling, building.roof, building.room, building.stair]
keywords: [draw a building, new building, draw walls, draw a room, build a model, start a building, levels, wall chain, type a length, location line, top constraint, door, window, floor, ceiling, roof, stair, room, grid line, two letter keys, WA, DR, WN, FL, CE, RF, RM, ST, GD, LV]
related: [cad-guide-building-edit, cad-guide-building-sheet, cad-guide-building-send, cad-guide-building-open, cad-guide-building-plan, cad-building-new, cad-building-wall, cad-building-door, cad-building-room]
order: 171.2
---
# Draw a building

BUILDING does not only read an architect's model. It also draws a building: levels, walls, doors, windows, floors, ceilings, a roof, rooms and a stair. Each one is a real element, so PROPERTIES, the plan, the element list, TAKEOFF and the IFC export all see it. Every tool is on the {{ui:BUILDING › DRAW}} tab.

## Start a building
1. Go to the BUILDING workspace.
2. Click {{ui:BUILDING › BUILDING › OPEN}} › **New Building**. The design gets **Level 1** at 0'-0" and **Level 2** at 10'-0", and the screen shows Level 1's plan. A message says "New building: Level 1 and Level 2".
3. If the design already has a building, a window asks "Start a new one in its place?" Click **New Building**, or **Cancel**. Undo brings the old one back.

You can also draw on top of an architect's model you opened. See [Open an architect's model](help:cad-guide-building-open).

## How a tool works
- Click a tool on the DRAW tab, or type its two letters on the canvas (for example {{key:W}} then {{key:A}} for a wall). The tab's tool opens a small window with the tool's options, and the hint line over the canvas says what to click next.
- The screen turns to the plan of the level you are on. To draw on another level, click that level in the browser's **Levels** folder first.
- The pointer snaps, in this order: the end of a wall, the face or middle of a wall, a grid crossing, a grid line, a line on the sheet under the plan (see [Trace over a sheet](help:cad-guide-building-sheet)), then the design's grid step. The hint names what it snapped to, for example "on the end of the Partition". Hold {{key:Shift}} to keep a line straight. Hold {{key:Alt}} to turn snapping off.
- A wall, a grid line or a stair that nothing snapped comes onto level or plumb by itself when the pointer is close to it (about 10 pixels, 12 degrees at most). The line turns red when level and green when plumb, with a **Horizontal** or **Vertical** symbol beside it and a dashed line running on past the pointer. A turn of exactly 90° from the wall before shows a **Perpendicular** symbol. Red and green mean level and plumb only: the lines of a sheet under the plan that a tool snaps to are orange. None of it is saved or printed.
- A ghost shows what the next click will make.
- Esc takes back what you started, and Esc again leaves the tool. {{key:Backspace}} takes back the last point.
- Each finished action is one step in Undo ({{key:Ctrl+Z}}), and {{key:Ctrl+Y}} puts it back.
- A refused action says why in a message, for example "Pick a wall to put it in" or "Add a level above first".

## Type a length
While a wall, a grid line or a stair is going, type a number on the canvas. A box opens at the cursor with the **Length** in it. The **Length** box sits on a dimension beside the line, and the **Angle** box on an arc from the right. Type the length, for example 12'6, and press {{key:Tab}} to go to the **Angle** box. The angle is 0 to 180 and goes on the side the pointer is on: with the pointer below the right, 45 is 45° below it. An angle over 180, or a negative one, is counter-clockwise as typed. Press {{key:Enter}} to lay it. The line is drawn that long along the way the pointer points, or at the angle you typed. A box you typed in turns orange and holds its value. A rectangle has **Width** and **Height** boxes instead.

## Levels and grid lines
- {{ui:BUILDING › DRAW › LEVEL}}: type a **Name** and the **Elevation** of the floor, then click **OK**. A new level starts ten feet over the highest one. To rename or move a level later, see [Edit what you drew](help:cad-guide-building-edit).
- {{ui:BUILDING › DRAW › GRID}}: click the two ends of a line. The **Label** box starts on the next letter (A, B, C ... Z, then AA), or the next number when the last label is a number. Type your own, or clear it and the line gets the next one. Walls snap to grid lines and to their crossings.

## Walls
Click {{ui:BUILDING › DRAW › WALL}} (key {{key:W}} {{key:A}}). The options:

| Option | What it does |
| --- | --- |
| Type | The wall type: its thickness and fire rating. A new building comes with starter types (partitions, 1-hour and 2-hour partitions, and 8" and 12" block walls). Add your own in [Types…](cmd:building.types). |
| Height | **Up to Level 2** ties the top of the wall to the level above (the **top constraint**), so the wall follows that level. **Unconnected** gives the wall a height of its own. It starts on the next level up when there is one. |
| Unconnected Height | Shows only for Unconnected. Starts at 10 ft. |
| Location Line | Which part of the wall sits on the line you draw: **Center**, **Face Out** or **Face In**. Face Out and Face In follow the way you draw: walls drawn clockwise have Face Out outside. |
| Fire Rating | For example 1 HR or 2 HR. Leave it empty for none. |
| Chain | On, each corner starts the next wall. Off, every two clicks make a wall. |

1. Click where the wall starts.
2. Click each corner. Or type a length and press {{key:Enter}}.
3. Press {{key:Enter}} to end the run, or click the first point again to close it. The walls of the run are made together, and corners are joined. Click **OK** in the window to end the run and leave the tool.

The WALL group's menu has two more ways. [Rectangle Wall](cmd:building.wallRect): click two opposite corners, or type the **Width** and the **Height**, and four walls close round it. [Pick Line Wall](cmd:building.wallPick): point at a grid line or the face of a wall and click, and a wall is drawn along it.

## Doors and windows
Click {{ui:BUILDING › DRAW › DOOR}} (key {{key:D}} {{key:R}}) or {{ui:BUILDING › DRAW › WINDOW}} (key {{key:W}} {{key:N}}), point at a wall and click. The door or window is put in that wall, the host wall, on the side you pointed at. {{key:Space}} puts it on the other side.
- **Type**: the size. Each type has its own width and height. The list holds the building's types: the starter types a new building comes with, and any you add in [Types…](cmd:building.types).
- **Mark**: starts on the next free one, D-101 for doors and W-101 for windows.
- **Sill** (windows): the height of the bottom above the floor. It starts at 3 ft.
- **Swing** (doors): **Type** takes the swing the type has, or pick **Left** or **Right**.

A door or window needs a wall: pointing at nothing says "Pick a wall to put it in". It moves with its wall.

## Rooms, floors and ceilings
- {{ui:BUILDING › DRAW › ROOM}} (key {{key:R}} {{key:M}}): click inside walls that close round a space. The room takes its edges from the walls, and the hint shows its area. Set the **Number** (it starts on the next free one on the level: 101, 102 ... on Level 1, 201, 202 ... on Level 2) and the **Name** (starts as Room). If the walls leave a gap the message says where, and a room that is there already says so.
- {{ui:BUILDING › DRAW › FLOOR}} › [Sketch Floor](cmd:building.floor) (key {{key:F}} {{key:L}}): click the corners; click the first corner or press {{key:Enter}} to close it. [Floor from Room](cmd:building.floorRoom): click inside a room the walls close. Pick the floor's **Type** from the building's types (the starter types, or yours from [Types…](cmd:building.types)).
- {{ui:BUILDING › DRAW › CEILING}} › [Ceiling by Room](cmd:building.ceilingRoom) (key {{key:C}} {{key:E}}): click inside a room. [Sketch Ceiling](cmd:building.ceiling): click the corners. Set the **Height Above Level** (starts at 9 ft) and the **Type** (from the building's types: the starter types, or yours from [Types…](cmd:building.types)). A room's ceiling height in PROPERTIES then comes from this ceiling. See [Room ceiling](help:cad-guide-building-plan).

## Roof and stair
- {{ui:BUILDING › DRAW › ROOF}} (key {{key:R}} {{key:F}}): click the corners of the footprint, close it, then click the way the roof rises. The arrow shows the way: it points to the nearest of the four directions. Set **Rise per 12** (starts at 3). The roof is one plane, and its corners snap to the walls of the level below.
- {{ui:BUILDING › DRAW › STAIR}} (key {{key:S}} {{key:T}}): click the foot of the stair, then its top. It rises to the level above, so the building needs one: otherwise the message says "Add a level above first". **Width** starts at 3'-6". It is one straight run.

## Keys
| Tool | Keys |
| --- | --- |
| Wall | W A |
| Door | D R |
| Window | W N |
| Sketch Floor | F L |
| Ceiling by Room | C E |
| Roof | R F |
| Room | R M |
| Stair | S T |
| Grid Line | G D |
| Level | L V |

Type the two letters one after the other on the canvas. The first letter waits for the second. Move, Copy and Rotate have keys too: see [Edit what you drew](help:cad-guide-building-edit).

> Tip: draw the outside walls first with Rectangle Wall, then the partitions, then doors and windows, then click inside each space with Room.

{{show:building.wall}}
