---
program: jdcad
area: DRAWING
kind: command
commands: [dw.tag]
keywords: [tag, tag by category, label, put a label back, missing label, piece number, duct size, air device tag, VAV tag, TG]
related: [cad-dw-tagall, cad-dw-showlabels, cad-dw-labelstyle, cad-guide-duct-labels, cad-dw-spot]
order: 145
---
# Tag

Tag gives one thing on a duct plan its label with a click: a piece its number, a straight its run's size and T= / B=, an air device its type, neck and airflow, a box or a unit its tag. It is for the labels the sheet makes on its own.

## How to use it
1. Click **Tag**, or type TG on the sheet.
2. In the TAG box, pick an **Orientation**: Along the Duct (the sheet's own way), Horizontal or Vertical.
3. Turn **Leader** on to put the label out on a leader, and type its **Leader Length**. The length is on the paper, like 1/2".
4. Point at a piece, an air device, a box or a unit. It lights up. Click it.

With a leader, the label goes out on the side of the duct you clicked. Each click is one step in Undo. Click **Done** or press {{key:Esc}} when you are through.

## What a tag does
- A label you deleted comes back.
- A label the drawing's label style turns off shows anyway, for that one thing. See [Label Style](help:cad-dw-labelstyle).
- A stub too short for a size of its own gets its size and T= / B=.

A thing that is labelled already says so: drag its label where you want it. A piece with no number on this sheet and a box with no tag in the takeoff have nothing to tag.

If the plan's labels are turned off, the first click turns them on, as a step of its own, and a note says so.

## Where it is
{{ui:DRAWING › DUCT › ANNOTATE}} · {{ui:DRAWING › DRAWING › LABELS}} · type TG on the sheet

{{show:dw.tag}}
