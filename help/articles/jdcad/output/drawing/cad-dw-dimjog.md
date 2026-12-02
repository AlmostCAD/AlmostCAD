---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dimJog]
keywords: [jogged linear, dimjogline, djl, jog, not to scale, nts, broken dimension line, zigzag, dimension not to scale]
related: [cad-dw-dim, cad-dw-dimbreak]
order: 151
---
# Jogged Linear

Jogged Linear puts a jog (a zigzag) in a linear dimension's line. It shows the length is not drawn to scale.

## How to use it
1. Click **Jogged Linear** (or type DJL on the sheet).
2. Click a linear dimension where the jog goes. The jog stays inside the line, clear of its ends.
3. Click more dimensions, or press {{key:Esc}} to end.

Each jog is one step in Undo.

## Take a jog out
Right-click the dimension and pick **Remove Jog**.

## Where it is
{{ui:DRAWING › DRAWING › DIMENSIONS}} (in the group's menu) · type DJL on the sheet

{{show:dw.dimJog}}
