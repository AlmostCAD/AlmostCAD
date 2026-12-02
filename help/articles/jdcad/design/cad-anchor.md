---
program: jdcad
area: DESIGN
kind: command
commands: [anchor]
keywords: [ride on, attach, stick to, glue, follow body, fastener follows, bolts move with plate, mate lite]
related: [cad-anchor-release, cad-move, cad-part-insert, cad-guide-move-copy]
order: 61
---
# Anchor

Anchor ties bodies to the body they ride on. When that body moves, they move with it.

## How to use it
1. Click **Anchor**.
2. Click the bodies that will ride in the **Bodies** box. These are the screws, washers, brackets or other parts.
3. Click the body they ride on in the **Anchor To** box. This is the plate or frame.
4. Click **OK**.

Now when you use [Move/Copy](cmd:move) on the plate, the bodies anchored to it come along.

## Tips
- Parts you place with [Insert Part](cmd:part.insert) can be anchored to the part under them with **Anchor to Part**.
- A body cannot ride on itself. If you pick it, AlmostCAD says "A body cannot ride on itself: pick a different body to anchor to".
- A body that already rides on one of the bodies you picked has to be released first. AlmostCAD says "That body already rides on one of these: release it first".
- To let go, use [Release Anchor](cmd:anchor.release).

## Where it is
{{ui:DESIGN › SOLID › ASSEMBLE}}

{{show:anchor}}
