---
program: jdcad
area: TAKEOFF
kind: guide
commands: [takeoff.move, takeoff.rotate, takeoff.copyMove]
keywords: [move duct, turn duct, pivot, set pivot, x y z distance, z angle, copy and move, offset up down, swing branch, change elbow angle]
related: [cad-takeoff-move, cad-takeoff-rotate, cad-takeoff-copymove, cad-guide-takeoff-pick, cad-guide-takeoff-connectors]
order: 70
---
# Move, rotate and copy and move

Use these when you want an exact distance or angle. For a quick nudge, drag the piece. See [Pick and drag](help:cad-guide-takeoff-pick).

## Move by a distance
1. Pick what to move.
2. Press {{key:M}} or click **Move**. The **MOVE** window opens. Arrows and squares show on the piece.
3. Type how far in **X Distance**, **Y Distance** and **Z Distance**. Or drag an arrow (one way), a square (two ways) or the center (any way). The duct shows where it will go.
4. Click **OK**. Click **Cancel** to put it back.

The ducts on each side stretch to stay connected. If you move a piece up or down, offsets are made where it meets what stays. If it cannot be done, the window says why and the piece stays.

A tee, a unit, a VAV box or the grille under a drop that a moved duct is joined to stays joined. A box stays in line with the ducts on it, and a branch hung on the moved line comes along with its boxes. A unit, a box or a drop's grille moved off its duct keeps the ducts on it square: a jog of two elbows goes in, not a slanted piece.

## Turn
1. Pick what to turn.
2. Press {{key:R}} or click **Rotate**. The **MOVE** window opens with **Z Angle** ready.
3. Type the angle, or drag the turn dot.
4. Click **OK**.

What turns:
- **An elbow alone**: the duct after it swings round the elbow. Its angle changes.
- **A tap alone**: its branch swings round where it taps on the main.
- **An air device alone**: it turns where it is. Its face and neck turn. It does not move. A grille standing on a duct's end does not turn.
- **A whole line, or several things**: they turn about a pivot.

Turn a main or one of its elbows and the boxes on its branches, and what is past them, turn with it.

**Set Pivot** is the button over the fields. Click it, drag the handle or click a connector or a duct to put the pivot there, then click the tick. It is not shown for an elbow, a tap or an air device alone.

You can set a distance and an angle together. Then it turns and moves in one step.

## Copy and move
1. Pick whole duct lines. {{key:Tab}} picks the whole line.
2. Press {{key:C}} or choose **Copy and Move**.
3. The **COPY** window opens. Type the distances, or drag, as for Move.
4. Click **OK**. The copies are picked.

The copies keep their sizes and heights. A branch copied without its main is left with an open end. The lines are also kept for Paste.

## What does not move
- A **tee** stays where its ducts meet. Move a duct on it, or make the tee a tap (PROPERTIES).
- A **transition**, an **offset** or a **damper** slides along its duct.
- An **air device** or a **box** moves in plan, with the flex or ducts coming along.

## Tips
- Moving a piece whose heights are set by hand keeps those heights.
- If a move cannot be done, the window or a message says why, and nothing changes.
