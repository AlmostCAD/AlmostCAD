---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dm.move, dw.dm.copy, dw.dm.rotate, dw.dm.mirrorPick, dw.dm.mirrorDraw, dw.dm.scale, dw.dm.align]
keywords: [move drafting, copy drafting, rotate drafting, turn, mirror, flip, scale, bigger, smaller, align, line up, mv, co, cc, ro, mm, dm, re, al, base point, multiple copies, center of rotation]
related: [cad-guide-modify-drafting, cad-dw-dm-offset, cad-guide-drafting-aids]
order: 63
---
# Move, Copy, Rotate, Mirror, Scale and Align drafting

Pick the drafting first, or start the tool and pick it then. A click picks an item, a window picks several, and **Enter** or **Space** goes on. Align is the one that picks no drafting first: see below.

## Move (MV) and Copy (CO)
Click the point it moves from, then where it goes. You can also type how far toward the pointer (10'6", 3'<45). What you type is in real feet and inches when the first point is on a view, and in paper inches on the bare paper. Move ends once the drafting is moved.

Copy makes a copy at each click while **Multiple** is on (it starts on). **Enter** ends it. **Esc** lets go of the point it is copied from, and a second **Esc** ends it.

## Rotate (RO)
It turns about the middle of what is picked. Press **Space**, or **Place Center**, and click to put the center somewhere else. Click where the angle starts, then where it ends. Or type the angle in degrees, counterclockwise, and press **Enter**. **Copy** turns a copy and leaves the original.

## Mirror - Pick Axis (MM) and Mirror - Draw Axis (DM)
- **Pick Axis**: click the line to mirror about. It can be drafting, a duct's side or center line, a wall or a grid line.
- **Draw Axis**: click two points on the line.

**Copy** is on to start, so the original stays.

## Scale (RE)
- **Numerical**: click the base point, and it is scaled by **Scale** (2 makes it twice as big).
- **Graphical**: click the base point, then a point at the length now, then where that length goes.

Typing a number and pressing **Enter** scales by it. **Copy** scales a copy.

## Align (AL)
Nothing is picked first. Click the line to line up with. It can be drafting, a duct, a wall or a grid line. Then click the drafting line to move onto it. The drafting moves square across, whole. The two lines must run the same way.

## The keys
MV, CO, RO, MM, DM and AL are the duct's keys too. They work on the drafting when drafting is picked, or when no duct is picked and the DRAFT tab is up. Otherwise they work on the duct. RE is always Scale here.

## Where they are
{{ui:DRAWING › DRAFT › MODIFY}} (Mirror, Scale and Align in its menu) · the keys MV, CO, RO, MM, DM, RE, AL

{{show:dw.dm.move}}
