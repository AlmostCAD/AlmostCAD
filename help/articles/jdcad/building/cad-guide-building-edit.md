---
program: jdcad
area: BUILDING
kind: guide
commands: [building.move, building.copy, building.rotate, building.delete, building.types, building.editType, building.levels, building.props]
keywords: [edit a building, change a wall, move a wall, copy a wall, rotate, delete, grips, pull a wall end, properties, edit properties, type, edit type, types, change type, levels, edit levels, undo, fire rating, thickness, top constraint, location line, host wall, many at once, varies, shape, change what I drew, change an architect's model]
related: [cad-guide-building-draw, cad-guide-building-open, cad-guide-building-send, cad-building-move, cad-building-copy, cad-building-rotate, cad-building-delete, cad-building-types, cad-building-edittype, cad-building-levels, cad-building-props, cad-building-reread]
order: 171.4
---
# Edit what you drew

You can change anything you drew, and the real elements of an architect's model you opened. Every change is one step in Undo ({{key:Ctrl+Z}}, and {{key:Ctrl+Y}} to put it back). Your changes are kept with the design. The tools are on the {{ui:BUILDING › MODIFY}} tab.

## Pick what to change
- Click an element on the plan or in 3D, or click its row in the browser.
- {{key:Shift}}+click adds to the pick (in the browser, Shift picks a run of rows, and {{key:Ctrl}}+click adds one).
- Drag a box. Left to right takes what is whole inside the box. Right to left takes what the box touches.
- {{key:Esc}} lets go of the pick.

PROPERTIES opens beside the canvas with the rows of what is picked.

## Move, Copy, Rotate and Delete
Pick first, then click the tool. You can also click the tool first, and then pick and press {{key:Enter}}.

- [Move](cmd:building.move) (key {{key:M}} {{key:V}}): click the point to move from, then where to. Or type how far. {{key:Shift}} keeps it straight. A wall takes its doors and windows with it, and walls joined to it follow. Hold {{key:Alt}} to leave what is joined where it is.
- [Copy](cmd:building.copy) (key {{key:C}} {{key:O}}): click the point to copy from, then where each copy goes. Every click puts another copy. {{key:Enter}} or {{key:Esc}} ends. A wall is copied with its doors and windows. A room is not copied: draw a room inside the copy.
- [Rotate](cmd:building.rotate) (key {{key:R}} {{key:O}}): click the point to turn about, click where the angle starts and where it ends. Or type the angle. Doors and windows turn with their wall.
- [Delete](cmd:building.delete): press {{key:Delete}}. A wall takes its doors and windows with it ("Deleted wall and its 2 doors"). A door deleted alone leaves the wall whole. A folder's right-click menu has **Delete All** and asks first.

Move and Delete work on a **shape** too (something an architect's file has that could not be built as a real element), but a shape is only moved or hidden. It cannot be copied or turned.

## Pull with grips
Pick a wall on the plan. A round grip shows at each end and a cube-shaped one at the middle. Drag an end to lengthen or shorten the wall. The joined walls follow. Drag the middle grip to move the wall. A floor and a ceiling show a grip at each corner.
- A ghost shows the result while you drag. Letting go is one step in Undo.
- Type a length while you drag an end and press {{key:Enter}} to put it there.
- {{key:Shift}} keeps the wall end straight, {{key:Alt}} keeps it from joining the walls it meets, and {{key:Esc}} puts it back.

A roof you drew shows no grips, and PROPERTIES says to delete it and draw it again. A stair, a grid line and a room show no grips either: change them in PROPERTIES, or delete them and draw them again. A roof read from an architect's file has corner grips.

## Change it in PROPERTIES
Type in a row and press {{key:Enter}}, or click out of the box. A value that is refused turns red and a message says why. The rows that can be changed:

| Pick | Rows |
| --- | --- |
| Wall | Type, Thickness, Top constraint, Height, Base offset, Location line, Fire rating |
| Door | Mark, Type, Width, Height, Sill, Swing, Flip, Fire rating, Host wall |
| Window | Mark, Type, Width, Height, Sill, Flip, Host wall |
| Floor | Type, Thickness, Offset |
| Roof | Thickness, Slope, Direction |
| Ceiling | Type, Height above level |
| Room | Number, Name |
| Stair | Width |
| Grid line | Grid line (its label) |

- **Thickness** reads "(from type)" when the wall's type sets it. Change the type with Edit Type…, below.
- **Height** reads "(follows its level)" when the top constraint ties the wall to a level. Change **Top constraint** to Unconnected to type a height.
- **Fire rating** takes a rating such as 1 HR, 2 HR or 45 min. Type none to take it off.
- **Flip** puts a door or window on the wall's other side. **Host wall** shows the wall it is in and cannot be edited.
- **Slope** is inches of rise in 12, for example 6 in 12. **Direction** is degrees counter-clockwise from the right.
- Pick several of one kind: a row where they differ says **varies**, and what you type goes on all of them. Pick different kinds and PROPERTIES lists a count of each kind, with nothing to type.
- A column or a beam cannot be changed here: delete it and draw it again.

## Types
A type holds what every wall, door or window of its kind shares.
- [Types…](cmd:building.types) lists every type, grouped as Walls, Doors, Windows, Floors and Ceilings, with the values and how many elements use each. Change a name or a value where it stands. To add one, pick the type to copy in the **From** list, type a **New type name** and click **Add**. The **From** list also offers the starter types an opened file does not have. A type that is used cannot be deleted. Click **Done**.
- [Edit Type…](cmd:building.editType): pick elements of one type, then click it. The window shows the name and the values, and says "This changes all 6 walls of this type". Click **Change Type**. **Duplicate…** asks a name, makes a new type from this one and puts the picked elements on it.
- To put one wall on another type, pick it and choose the **Type** row in PROPERTIES. **New Type…** is the last choice in that list.

A New Building comes with the starter types. A building opened from an architect's file has the types in that file.

## Levels
[Edit Levels…](cmd:building.levels) opens **EDIT LEVELS**: the levels from low to high with their elevations. Rename a level, change its elevation, or add a level with the **Name** and **Elevation** boxes on the last line and **Add**. The trash button deletes a level, and everything on it goes too (Undo brings it back). Walls tied up to a level follow it when its floor moves. Click **Set Levels**.

## Read Again keeps your changes
When the design has changes on top of an opened file, [Read Again](cmd:building.reread) asks first: **Keep My Edits** lays your changes on the file as it is now, **Start from the File** drops them (Undo brings them back), or **Cancel**. A change whose element is no longer in the file is skipped, and **Counts…** lists it.

{{show:building.move}}
