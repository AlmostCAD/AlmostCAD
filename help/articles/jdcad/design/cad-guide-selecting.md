---
program: jdcad
area: DESIGN
kind: guide
commands: []
keywords: [select, pick, window select, crossing select, box select, select other, selection filter, priority, selection set, invert, select through, freeform, paint select, hidden pick]
related: [cad-getting-started, cad-guide-navigating, cad-togglevis]
order: 3
---
# Selecting

This guide shows how to pick bodies, faces and edges, pick many at once and pick things that are hidden behind others.

## Pick with a click
1. Click a part. By default you get the whole body, because **Body Priority** is on.
2. Hold {{key:Shift}} or {{key:Ctrl}} and click to add to the pick, or to drop one.
3. Click empty space to clear the pick.
4. Double-click to pick the whole component.
5. To get a face or an edge, change the priority. Open the **SELECT** group and use **Selection Priority**.

## Pick a lot with a region
1. Press on empty space and drag. A box or an outline shows.
2. A box dragged left to right is a **Window** pick. It gets only what is fully inside.
3. A box dragged right to left is a **Crossing** pick. It gets anything the box touches.
4. A freeform outline drawn clockwise is a Window pick. Counter-clockwise is a Crossing pick.

The menu under **SELECT** has the modes: **Window Selection**, **Freeform Selection** and **Paint Selection** (keys {{key:1}}, {{key:2}} and {{key:3}}).

## Pick something that is hidden
Hold the left button still on the spot for about one second. The **Select Other** list opens. It has two tabs. **Depth** lists what is under the cursor, front to back. **Parents** lists the body the face belongs to, then the components around it, out to the design. Click the one you want.

## Filters and tools
Open the menu under **SELECT** to narrow what a click can get.
| Item | What it does |
| --- | --- |
| Selection Filters | Turn on or off: **Select Through**, **Select All**, **Bodies**, **Body Edges**, **Body Faces**, **Body Vertices**, **Components**, **Construction Geometry**. |
| Selection Tools | **Select By Name**, **Select By Boundary**, **Select By Size**, **Invert Selection**, **Seed And Boundary**. |
| Component Drag | When on, drag a component in the canvas to move it. When off, hold {{key:Alt}} to drag one. |
| Selection Priority | What a click prefers: **Select Body Priority**, **Select Face Priority**, **Select Edge Priority** or **Select Component Priority**. |

## Right-click picks first
A right-click picks what is under the cursor and then opens the marking menu. With something picked, the menu adds **Create Selection Set** first and **Find in Browser** last.

## Selection sets
A selection set remembers a group of picks.
1. Pick the things.
2. Right-click and choose **Create Selection Set**. It shows in the browser.
3. Right-click the set in the browser to **Select** it, **Update** it with your current pick, **Rename** it or **Delete** it.

## In a sketch
Double-click a sketch curve to pick the whole connected chain. A box picks curves the same way, Window or Crossing.

> Tip: If you cannot pick a face, check **Selection Priority** and **Selection Filters**. A filter that is off hides that kind of thing from your clicks.
