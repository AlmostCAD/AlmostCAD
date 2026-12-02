---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dimBreak]
keywords: [dimension break, dimbreak, break dimension, gap in extension line, dimension crossing, clean up crossings, remove breaks, break size]
related: [cad-dw-dim, cad-dw-dimspace, cad-dw-dimjog]
order: 153
---
# Dimension Break

Dimension Break cuts gaps in a dimension's extension lines, dimension line or leader where other lines cross them. That keeps a busy plan readable.

## How to use it
1. Pick the dimensions to break, or pick none.
2. Click **Dimension Break**. With dimensions picked, Auto (or Remove) works on them at once.
3. Click more dimensions to do the same to them. Press {{key:Esc}} or **Done** when you are finished.

## The dialog
- **Break**:
  - **Auto** (the start): a gap wherever a duct line, another dimension, a leader, a label, a note, a balloon or a drafting line crosses it. The gaps move when those things move. The background's lines, hatching and match lines do not break it.
  - **Manual**: click two points on one of its lines for a gap of your own.
  - **Remove**: takes a dimension's breaks out.
- **Break Size**: how wide each gap is where a line crosses. **1/16"**, **3/32"**, **1/8"** (the start), **3/16"** or **1/4"**. Where it passes through words, the gap runs through them with half that much room each side.

## Good to know
- Linear, angle, arc length and ordinate dimensions break. A radius, diameter or spot elevation does not.
- Each Auto, Manual break or Remove is one step in Undo.
- Right-click a broken dimension and pick **Remove Breaks** to take its breaks out.
- A dimension set to Auto with nothing crossing it now breaks as soon as something does.

## With AI control
An AI app connected through AI control can break a dimension too: Auto, a break by hand on one of its lines (from and to along it), or none, with the break size. It names the dimension by its number in the list. See [AI control](help:suite-ai-control).

## Where it is
{{ui:DRAWING › DRAWING › DIMENSIONS}} (in the group's menu)

{{show:dw.dimBreak}}
