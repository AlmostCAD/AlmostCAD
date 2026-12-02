---
program: jdpdf
area: MARKUP
kind: command
commands: [select]
keywords: [pointer, arrow tool, move markup, edit markup, grips, box select, window select, crossing]
related: [pdf-delete, pdf-guide-markups, pdf-lock]
order: 23
---
# Select

The everyday tool: click a markup to select it, then move it, reshape it or change it.

## How to use it
1. Press {{key:V}} (or {{key:Esc}} from another tool).
2. Click a markup to select it. {{key:Ctrl}}+click adds or removes markups from the selection.
3. Drag it to move it. Hold {{key:Shift}} while dragging to keep the move straight across or straight up and down.
4. Drag a square handle (grip) to reshape it. Corner grips on a stamp or signature keep its proportions.
5. Click empty paper to let go.

## Selecting several
- Drag a box on empty paper. Dragging **left to right** (blue box) picks markups fully inside it. Dragging **right to left** (green dashed box) picks anything the box touches.
- {{key:Ctrl+A}} selects every markup on the page.

## Double-click does the quick edit
| On this | Double-click does |
| --- | --- |
| Text box, callout, Cloud with Note box | Edits the text. |
| Note | Opens the note. |
| Link | Goes to where it points. |
| Replace Text, Dimension, Revision Delta, Symbol | Edits its text. |
| Polyline, polygon, cloud, area | Adds a point on the line where you clicked. |

## Tips
- Arrow keys nudge the selection a little. {{key:Shift}}+arrow nudges ten times as far.
- {{key:Ctrl}}+click a corner grip of a polyline or polygon to remove that point.
- Locked markups can be clicked but not moved.
- Clicking another program's link (a hyperlinked sheet index) on empty paper follows it. {{key:Alt+Left}} comes back.

## Where it is
{{ui:MARKUP › SELECT}} · key {{key:V}}

{{show:select}}
