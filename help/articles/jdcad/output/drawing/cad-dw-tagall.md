---
program: jdcad
area: DRAWING
kind: command
commands: [dw.tagAll]
keywords: [tag all not tagged, tag all, missing labels, label everything, missing numbers, missing sizes, untagged]
related: [cad-dw-tag, cad-dw-showlabels, cad-dw-labelstyle, cad-guide-duct-labels]
order: 146
---
# Tag All Not Tagged

Tag All Not Tagged labels everything on this sheet's duct plans that has no label, in one step. It fills in missing piece numbers and sizes before you issue a sheet.

## How to use it
1. Click **Tag All Not Tagged**. To tag only some things, pick them on the plan first.
2. In the TAG ALL NOT TAGGED box, pick **All objects in current view** or **Only selected objects in current view**. The second one can be picked only when something is picked.
3. Check the categories to tag: **Piece numbers**, **Duct sizes and heights**, **Air devices**, **VAV boxes and units**.
4. Turn **Leader** on to put each new label out on a leader, and type its **Leader Length**. The length is on the paper, like 1/2".
5. Pick a **Tag Orientation**: Along the Duct, Horizontal or Vertical.
6. Click **OK**.

A note says how many tags went on. It is one step in Undo. If everything is labelled, the note says so.

## What it tags
- Labels you deleted come back.
- Labels the drawing's label style turns off show for what had none.
- Stubs too short for a size of their own get their size and T= / B=.
- A piece with no number on this sheet and a box with no tag in the takeoff are left out.

The leader, its length and the orientation you pick are kept for Tag too, until you close AlmostCAD.

If a plan's labels are turned off, Tag All Not Tagged turns them on first, as a step of its own, and a note says so.

## Where it is
{{ui:DRAWING › DUCT › ANNOTATE}} · {{ui:DRAWING › DRAWING › LABELS}}

{{show:dw.tagAll}}
