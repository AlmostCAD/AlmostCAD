---
program: jdvector
area: Object menu
kind: command
commands: [object.move]
keywords: [move, nudge, shift, exact distance, offset by number]
related: [vec-guide-transform, vec-object-transformagain]
order: 250
---
# Move

Moves the selected objects by a distance you type.

## How to use it
1. Select the objects.
2. Pick {{ui:Object › Transform › Move}}, press {{key:Ctrl+Shift+M}}, or press {{key:Enter}} with the Selection tool.
3. In the **MOVE** window type **Horizontal** and **Vertical**, or **Distance** and **Angle**. Both pairs start at 0. Whichever pair you typed in last is the one that counts, and the other follows it.
4. Click **OK** to move the objects, or **Copy** to leave them and move a copy.

## Tips
- To the right is positive. Up is positive too, unless your preferences count Y downward.
- The angle is in degrees, counter-clockwise from the right.
- A move of zero is refused ("A move of zero would not move anything. Type how far to move").
- Keep **Preview** checked to see the result on the drawing before you click OK. It is on by default.
- It is grayed out when nothing is selected. One undo step named Move.

## Where it is
{{ui:Object › Transform › Move}} · key {{key:Ctrl+Shift+M}}

{{show:object.move}}
