---
program: takeoff
area: REVIEW
kind: guide
commands: []
keywords: [layers, show as layers, colour by layer, color by layer, hide ductwork, hide architecture, mark as, wrong layer, what is this line, identify line, show all layers, clean up sheet, declutter]
related: [tk-guide-review, tk-guide-duct-runs, tk-guide-legend, tk-guide-reading]
order: 50
---
# Layers

A plan sheet is a PDF, so it usually has no layers of its own. AlmostTakeoff sorts every line and word of a plan sheet into layers: ductwork, air devices, tags, architecture and so on. You can then hide the walls and see only the duct, or check what the engine took for duct.

## Turn the layers on
1. Pick a plan sheet. The **Layers** section shows in the left panel. It only shows on a plan sheet, unless **Show as layers** is already on. Then on any other sheet it says "plan sheets only".
2. Tick **Show as layers**. A box says "Sorting the sheet into layers…". It takes a moment the first time.
3. The sheet is drawn from its own lines, a layer at a time.
4. Tick **Color by layer** to color every line and word by its layer. It is off until Show as layers is on.

Your layer choices are kept for the drawing set.

## The layers
| Layer | Holds |
| --- | --- |
| Ductwork | Supply, Return, Exhaust, Transfer, Outside air, and Not read as a run |
| Air devices | Diffusers and grilles |
| Equipment | VAV boxes, Units |
| Tags and labels | Duct sizes, Device tags, Room tags, Keynotes, Damper and access marks, Equipment tags, Leaders |
| Text | View titles, Dimension text, Notes, Schedule text |
| Dimensions, Grids | Dimension lines; grid lines and bubbles |
| Architecture | Walls, Doors, Windows, Fixtures and furniture, Hidden and ceiling lines, Other architecture |
| Hatches and fills | Fills, White masks, Hatch patterns |
| Sheet | Border, Title block, Schedules, Legend and notes |
| Symbols, Piping and other lines, Dashed lines, Heavy lines, Pictures | As named |
| Unclassified | What it could not sort |

Each layer in the list shows how many lines and words are on this sheet. A layer with parts has a small arrow to fold or open it.

The line at the bottom says how the sorting was done, for example "412 by what was read · 8,100 by pen and shape". If the PDF has its own layers, as a CAD program writes when it plots a PDF with layer information, lines on a layer whose name says what it is (walls, doors, ductwork, grids and so on) are sorted by that name first, and the line adds how many, for example "· 2,300 by the PDF's layers".

## Hide a layer
1. Clear the box beside the layer's name. It goes from the sheet.
2. A hidden parent hides what is in it. Its parts are grayed out. Tick the parent to bring them back.
3. Click **Show All** to bring every layer back.

A hidden layer stays hidden on every sheet.

## Find out what a line is
1. Click a line or a word on the sheet.
2. The caption on the sheet says what it is, for example "Supply (a line; right-click to mark it)". The layer is marked in the list.

## Mark it as another layer
When a line is in the wrong layer, tell AlmostTakeoff.
1. Right-click the line or word.
2. A list opens. Its first row says what the line is.
3. Point at **Mark As…** and pick the right layer. A message says "Marked as …".

The list also has **Hide …** (hides that layer) and **Show All Layers**.

Your marks are kept with the set. They stay after Read Again, as long as the line is still the same line.

## Tips
- Hide Architecture first to see the duct plainly.
- Lines in **Not read as a run** were sorted as duct but were not made into a run. Look at them if a run seems to be missing.
- A double line drawn in the duct's pen that the engine left out as a pipe is under **Piping and other lines**. A small box it left out as a tag's box is under **Tags and labels**, with the name inside it. See [Duct runs](help:tk-guide-duct-runs).
- If sorting fails, the message says "The sheet could not be sorted into layers".
