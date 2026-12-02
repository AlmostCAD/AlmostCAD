---
program: jdcad
area: DESIGN
kind: guide
commands: [move, anchor, anchor.release]
keywords: [move body, rotate body, copy body, translate, pivot, snap, place part, position part, bolts follow, riding, attach]
related: [cad-move, cad-anchor, cad-anchor-release, cad-guide-components]
order: 9
---
# Move/Copy and anchors

This guide shows how to move a part by an exact amount, and how to make fasteners follow the part they are on.

## Move a body by an exact amount
1. Click [Move/Copy](cmd:move) or press {{key:M}}.
2. Next to **Move Object**, pick **Bodies** (or **Components**) and click the thing to move.
3. Click the **Translate** button.
4. Type the **X Distance**, **Y Distance** and **Z Distance**. Fractions work.
5. Click **OK**.

## Turn a body
1. Click [Move/Copy](cmd:move) and pick the body.
2. Click the **Rotate** button.
3. Pick the **Axis**, type the **Angle** and click **OK**.

## Drag a body
1. In [Move/Copy](cmd:move), pick **Free Move**.
2. Drag the arrows, the flat squares or the dots on the handle. A drag snaps to 1/16 in and to whole degrees. Hold {{key:Shift}} to drag free.
3. To move the handle first, click **Set Pivot** and pick a corner, hole, edge or face.

## Line up two parts
1. Pick **Point to Point**. Click an **Origin Point** on the part you are moving, and a **Target Point** where it should land.
2. Or pick **Point to Position**. Click an **Origin Point** and type the **X Position**, **Y Position** and **Z Position** it should go to.

## Make a copy
Turn on **Create Copy** before you click **OK**. The original stays and the copy moves.

## Anchors: make parts follow
When you move a plate, the screws in it should come too. That is what an anchor does.
1. Click [Anchor](cmd:anchor).
2. Click the bodies that ride, in **Bodies**.
3. Click the body they ride on, in **Anchor To**.
4. Click **OK**.

Now every Move/Copy of the plate also moves the anchored bodies. Parts placed with [Insert Part](cmd:part.insert) can be anchored when you place them, with **Anchor to Part**.

To let go, click [Release Anchor](cmd:anchor.release) and pick the anchored bodies.

AlmostCAD stops two kinds of mistakes: a body cannot ride on itself, and a body cannot ride on one that already rides on it. It says what is wrong.

## If it will not move
- A grounded component cannot move. Right-click it in the browser and pick **Unground**.

> Tip: Move a component, not its bodies, when the parts belong together. The whole group goes at once.
