---
program: jdpdf
area: MARKUP
kind: guide
keywords: [annotations, comments, redline, markup tools, properties, color, line width]
related: [pdf-select, pdf-guide-review, pdf-guide-tool-chest, pdf-guide-text-boxes, pdf-markups-table]
order: 10
---
# Markups: draw, shape, label

Markups are what you draw on a sheet without changing the drawing: lines, clouds, text, stamps and so on. AlmostPDF saves them as standard PDF markups, so other PDF programs show them. When you reopen the file in AlmostPDF they are editable again.

## Draw a markup
1. Pick a tool on the MARKUP tab, or press its key.
2. Draw on the sheet. Each tool shows its steps in the status bar at the bottom.
3. The tool goes back to Select after one markup. Double-click a tool button to keep it on until {{key:Esc}}. You can also tick **Keep the drawing tool after each markup** in [Preferences](cmd:prefs).

## The tools
| Group | Tools |
| --- | --- |
| SELECT | [Select](cmd:select) V, [Hand](cmd:pan) H, [Zoom Window](cmd:zoom) Z, [Select Text](cmd:text-select) Shift+T |
| DRAW | [Pen](cmd:pen) P, [Highlighter](cmd:highlighter) I, [Highlight Text](cmd:highlight-text) Shift+I, [Eraser](cmd:eraser) Shift+E |
| SHAPES | [Line](cmd:line) L, [Arrow](cmd:arrow) A, [Polyline](cmd:polyline) Shift+L, [Rectangle](cmd:rect) R, [Ellipse](cmd:ellipse) E, [Polygon](cmd:polygon) G, [Cloud](cmd:cloud) C, [Cloud with Note](cmd:cloud-plus) Shift+C, [Arc](cmd:arc), [Dimension](cmd:dimension) D |
| TEXT | [Text Box](cmd:text) T, [Callout](cmd:callout) Q, [Note](cmd:note) N, [Strikeout](cmd:strikeout), [Replace Text](cmd:replace), [Revision Delta](cmd:delta) |
| STAMP | [Stamp](cmd:stamp) S, [Signature](cmd:image) Shift+S |
| REVIEW | [Tool Sets](cmd:tool-chest), [Symbols](cmd:symbol), [Link](cmd:link), [Snapshot](cmd:snapshot) Shift+G, [Compare](cmd:compare) |

## Change how a markup looks
1. Click the markup with the Select tool. The **Properties** panel on the right shows its settings.
2. Change what you need:
   - **Line color**, **Fill** and **Fill opacity**, **Opacity**, **Line width**, **Line style** (Solid, Dashed, Dotted).
   - For lines and arcs: arrowheads at the **Start** and **End**.
   - For text: text color, **Size**, **Align**.
3. The panel also holds **Review** (Status and Reply), and **Info** (Subject, Comment, Author, dates, and a Locked box).

Selecting several markups changes them all at once.

## Set how the next markups will look
1. Pick a tool but draw nothing, and clear the selection. The panel is headed with the tool's name and "next markups".
2. Set the color and width. The tool remembers them.
3. **Reset to standard look** at the bottom undoes it.
4. To make one existing markup the standard, right-click it and pick **Set as Default Style**.

## Move, copy and arrange
- Drag to move, drag grips to reshape. See [Select](cmd:select).
- [Copy](cmd:copy), [Cut](cmd:cut), [Paste](cmd:paste) and [Duplicate](cmd:duplicate) work between pages and files.
- [Bring to Front](cmd:bring-front) and [Send to Back](cmd:send-back) set what is on top.
- [Lock](cmd:lock) stops a markup being moved or deleted by mistake.
- [Delete](cmd:delete) or the [Eraser](cmd:eraser) remove markups. {{key:Ctrl+Z}} takes it back.

## Find and list them
- **Subject** is the name of the markup. It starts as the tool's name. Rename it to something useful.
- [Markups List](cmd:markups-table) shows all markups in a table. [Hide or show](cmd:toggle-markups) all of them on screen.

## Tips
- Hold {{key:Shift}} to draw straight or at 45 degrees, and watch for the red (level) and green (plumb) guide. Hold {{key:Alt}} to stop snapping to the drawing.
- Markups from other PDF programs show on the sheet but are listed as "From other programs". They cannot be edited here, only deleted.
- See [Keyboard and mouse](help:pdf-keys) for every key.
