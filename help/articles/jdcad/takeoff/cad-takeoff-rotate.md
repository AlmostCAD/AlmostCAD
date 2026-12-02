---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.rotate]
keywords: [turn, swing, spin, pivot, angle, change elbow angle]
related: [cad-guide-takeoff-move-rotate, cad-takeoff-move, cad-guide-takeoff-pick]
order: 140
---
# Rotate

Turns what is picked in plan. Drag the turn dot or type the angle.

## How to use it
1. Pick what to turn.
2. Click **Rotate** or press {{key:R}}. The **MOVE** window opens with **Z Angle** ready to type in.
3. Type the angle, or drag the turn dot.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Z Angle | The turn in degrees. The ring takes whole degrees; hold {{key:Shift}} for tenths. |
| Set Pivot | Puts the point it turns about where you want it. Click a connector or a duct to put it there. It is not shown for an elbow, a tap or an air device alone: they turn about their own spot. |

## What turns what
- An elbow alone: the duct after it swings round the elbow, and the elbow's angle changes.
- A tap alone: its branch swings round where it taps on the main.
- Several things or a whole line: they turn about the pivot.
- A transition, an offset, a damper, a joint and an air device have no Rotate.

## Where it is
{{ui:TAKEOFF › MODIFY › EDIT}} · key {{key:R}} · right-click list

{{show:takeoff.rotate}}
