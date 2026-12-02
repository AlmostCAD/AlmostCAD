---
program: jdcad
area: DESIGN
kind: command
commands: [drawing.new]
keywords: [shop drawing, create drawing, make drawing, views, ansi b, 11x17 drawing, parts list, detail drawing]
related: [cad-prefs, cad-fab-package]
order: 88
---
# New Drawing from Design

New Drawing from Design makes a shop drawing of the design on an ANSI B sheet (17 x 11), with a base view, projected views and a parts list.

## How to use it
1. Click **New Drawing from Design**. A dialog opens.
2. Fill it in (below).
3. Click **OK**. The drawing opens in the DRAWING workspace.

## Options
| Option | What it does |
| --- | --- |
| Add to | Only shows when the design already has a drawing. Pick that drawing to add a new sheet to it, or **A new drawing**. |
| Name | The sheet name. |
| Contents | **All visible bodies (follows the design)** or **Selected bodies**. Selected bodies only shows when you picked some. |
| Base view | The view the drawing starts from. |
| Projected | The extra views to add: Top, Side, Iso. |
| Style | **Visible and hidden edges** or **Visible edges only**. |
| Scale form | How the scale is written: **Ratio (1:12)** or **Architectural**. |
| Dimensions | How the numbers are written: **Bare numbers** or **Inch suffix**. |
| Project, Title, Heading | Text for the title block. |
| Parts list on the sheet | Puts a parts list on the sheet. It starts ticked when the design has more than one body. |

Scale form and Dimensions go away when you add a sheet to a drawing that already exists. That drawing keeps its own.

The sheet uses third-angle projection.

## Tips
- Pick the bodies first and choose **Selected bodies** to draw only those.
- Drawings are covered in their own articles. This page is only how to start one from a design.
- The drawings also go into the [Fab Package](cmd:fab.package).

## Where it is
{{ui:DESIGN › UTILITIES › DRAWING}} · File menu › New Drawing from Design

{{show:drawing.new}}
