---
program: jdpdf
area: MARKUP
kind: command
commands: [edit-objects]
keywords: [edit objects, edit lines, move lines, delete lines, change line color, line weight, fill color, group, select same, bring to front, send to back, edit linework, change drawing]
related: [pdf-guide-edit-pdf, pdf-edit-image, pdf-bring-front, pdf-send-back, pdf-select]
order: 63
---
# Edit Objects

Edit Objects changes what is already drawn in the PDF: its lines, shapes and pictures. It does not lay a markup on top. The lines themselves change.

## How to use it
1. Click **Edit Objects** in the EDIT PDF group on the MARKUP tab, or press {{key:Shift+O}}.
2. Click a line, shape or picture. It is outlined. The Properties panel says what you picked ("2 lines, 1 picture", for example).
3. Change it, move it or delete it.

## Pick more than one
- Drag a box on empty paper. Left to right takes what is wholly inside. Right to left takes what it touches.
- {{key:Shift}} adds to what you have. {{key:Ctrl}} toggles one in or out.
- {{key:Tab}} picks the next object under the pointer, when several lie on top of each other.
- **Select Same…** in the panel picks every object with the same Line Color, Fill Color, Line Weight, Line Style, Layer, or Same Kind of Object.
- {{key:Esc}} lets go of the selection.

## Move and delete
- Drag a selected object to move it. Hold {{key:Shift}} to keep it straight.
- The arrow keys nudge it. {{key:Shift}} with an arrow nudges 10 steps.
- {{key:Delete}} or the **Delete** button removes it.

## The Properties panel
- **Path**: **Line color**, **Line weight** (0 to 12 pt), **Line style** (Solid, Dashed, Dotted, Dash-dot, Long dash), **Line ends** (Flat, Round, Square), **Corners** (Sharp, Round, Bevel) and **Fill**. When the objects differ, the control says Mixed.
- **Arrange**: **To Front** and **To Back** draw the object over or under everything else in its part of the page. **Group** (two or more) makes them select and move together, and **Ungroup** undoes it. A group is forgotten when you go to another page.
- **Image**: when one picture is selected. See [Edit Image](cmd:edit-image).

To Front and To Back are off for text on its own, and are refused for an object with transparency.

## A drawing used more than once
If the object is part of a drawing used several times (a symbol or a block), the panel says so, and a change asks **Drawn More Than Once**: **Change All**, **Only This One** or **Cancel**.

## Tips
- Every change is one step in Undo.
- Text can be moved and deleted here, even text that cannot be retyped.
- When a change is refused, a message says why, for example "Nothing changed: it has transparency (moving it would lose that)".
- Save the file to keep the change.

## Where it is
{{ui:MARKUP › EDIT PDF}}

{{show:edit-objects}}
