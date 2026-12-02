---
program: jdcad
area: DESIGN
kind: command
commands: [sk.arcCenter]
keywords: [center point arc, centre arc, arc by center, arc from center]
related: [cad-sk-arc3, cad-sk-arctangent]
order: 118
---
# Center Point Arc

Center Point Arc draws an arc around a center you pick: you click the center, where it starts, then where it ends.

## How to use it
1. In a sketch, click **Center Point Arc**. It is in the menu under **CREATE** in the SKETCH tab.
2. Click the center of the arc.
3. Click where the arc starts. This also sets the radius.
4. Move around the center and click where the arc ends. The arc is made.

## The first leg
While you place the start, the line from the center shows the same cue as [Line](cmd:sk.line): red when it is level, green when it is plumb.

## Tips
- The way you swing the cursor after the start point decides which way the arc goes around.
- The end is placed on the circle the radius makes, so you only need to click toward the end angle.
- Click the center on the origin or an existing point to tie the arc to it.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.arcCenter}}
