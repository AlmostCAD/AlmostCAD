---
program: jdcad
area: DRAWING
kind: command
commands: [dw.labelLeaderAuto, dw.labelLeaderOn, dw.labelLeaderOff, dw.labelAttachedEnd, dw.labelFreeEnd, dw.labelRemoveBend]
keywords: [leader, label leader, tag leader, leader on, leader off, free end, attached end, elbow, bend, leader grip, move leader end]
related: [cad-dw-tag, cad-dw-align, cad-guide-duct-labels, cad-dw-labelstyle]
order: 147
---
# Label Leaders

A duct label's leader is the line from the label to what it names, with a dot on the end. AlmostCAD draws one when a label sits away from its piece. These commands set it yourself: Leader, Attached End and Free End.

## Leader on or off
Pick one or more labels, right-click one, and pick:
- **Leader Auto**: a leader when the label sits away, as AlmostCAD places it. This is how labels start.
- **Leader On**: a leader even when the label sits close. A label that touches what it names has none.
- **Leader Off**: never a leader, wherever the label sits.

## Attached End or Free End
- **Attached End**: the leader ends on what the label names and follows it when the duct moves.
- **Free End**: the leader's end stays where it is now. A label with no leader needs Leader On first.

## Grips
Click a label that has a leader. Two grips show on the leader:
- The **end grip** (a filled square at the dot). Drag it to move the leader's end. The end is free after that.
- The **bend grip**. On a straight leader it is a hollow square at the middle. Drag it to put a bend in the leader. On a bent leader it sits on the bend. Drag it to move the bend.

The label stays where it is when you drag a grip. From then on it counts as placed by hand: **Reset Label** puts it back where AlmostCAD places it, with its leader back on Auto. **Remove Bend** makes the leader straight again. Each change is one step in Undo. {{key:Esc}} while dragging a grip leaves it where it was.

## Notes
Right-click a note for **Add Leader** or **Remove Leader**. An added leader points half an inch down and to the left. Drag its end grip where it should point.

## Where it is
Right-click a duct label (Remove Bend shows when its leader has a bend) · {{ui:DRAWING › DRAWING › LABELS}} menu

{{show:dw.labelLeaderOn}}
