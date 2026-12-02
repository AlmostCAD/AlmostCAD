---
program: jdcad
area: DRAWING
kind: command
commands: [dv.section]
keywords: [cut view, section line, cross section, section A-A, hatch, cutting plane, duct section, section of duct plan, removed section, section scale, in line with parent]
related: [cad-dv-detail, cad-dv-base, cad-guide-drawing-views, cad-dw-ductsection]
order: 30
---
# Section View

Section View cuts a view along a line you draw and shows what is inside. The cut faces are hatched. On a shop drawing's duct plan it cuts the takeoff instead: see [Duct sections](help:cad-dw-ductsection).

## How to use it
1. Click **Section View**. Click the view to cut. It must be a base view, a projected view or a duct plan. Or right-click the view and choose **Section View**.
2. Click the start of the section line. It snaps to points on the view.
3. Click the end of the line. A line close to horizontal or vertical snaps to straight, and then a dashed red (level) or green (plumb) line runs on past the pointer, with a Horizontal or Vertical symbol beside the orange section line. The cue is only on the screen.
4. Move to the side you want to look from. A ghost of the section shows. (On a duct plan an arrow at each end of the line shows the way it looks instead.)
5. Click to place it. A section view lines up with the view it was cut from. (A duct plan's section takes one more click: the side you look from, then where it goes. It does not line up with the plan: it can go anywhere on the sheet. See [Duct sections](help:cad-dw-ductsection).)

Press {{key:Esc}} to step back one click. At the first click, {{key:Esc}} leaves the command.

## What you get
- The section line is drawn on the parent view with its letter.
- The new view is named SECTION A-A, then B-B and so on. The letter is picked for you.
- The section view shows no hidden lines.

## Tips
- To change the letter, select the section view and use [Edit](cmd:drawing.editItem). The label follows the new letter.
- The section uses the parent's scale to start. To draw it bigger or smaller, select it, choose [Edit](cmd:drawing.editItem) and type a **Scale** such as 1:6. Leave the box blank to follow the parent's scale again. A duct section has its own: change it in Edit.
- A section view slides only along its line from the parent. To put it anywhere on the sheet (a removed section), untick **In line with parent** in Edit, then drag it. Its letters on the cut line tell where it comes from. Tick the box again and it slides back square onto its line.
- Third-angle drawings put a section on the side it is looked from: the arrows point away from the view. A section that looks down on a level line goes above the line.
- The section line stops a short way past the view, and its letters stay inside the sheet's border.
- The "SCALE 1:12" line under SECTION A-A has its own switch: untick **Scale under label** in Edit to take it off and keep the label.
- If the section comes out blank, the message on screen tells why.

## Where it is
{{ui:DRAWING › DRAWING › CREATE}}

{{show:dv.section}}
