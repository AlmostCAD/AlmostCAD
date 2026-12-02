---
program: jdvector
area: Object menu
kind: command
commands: [path.average]
keywords: [average, line up points, align points, make points meet]
related: [vec-guide-group, vec-path-join, vec-path-joinaverage]
order: 402
---
# Average

Moves the selected points to their average place, so points that should meet do.

## How to use it
1. With the Direct Selection tool, select two or more points.
2. Pick {{ui:Object › Path › Average}} or press {{key:Ctrl+Alt+J}}.
3. In the **AVERAGE** window choose **Horizontal (the points line up at one height)**, **Vertical (the points line up one above the other)** or **Both (the points meet in one spot)**. Both is the first choice.
4. Click **OK**.

## Tips
- It does not join anything. Use [Join](cmd:path.join) after it, or [Join and Average](cmd:path.joinAverage) for both.
- The window remembers your last choice.
- It is grayed out until two or more points are selected ("Select two or more anchor points").
- A live shape that has a point moved becomes a plain path. One undo step named Average.

## Where it is
{{ui:Object › Path › Average}} · key {{key:Ctrl+Alt+J}}

{{show:path.average}}
