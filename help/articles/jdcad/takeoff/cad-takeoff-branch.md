---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.branch]
keywords: [new branch, tap on, add tap, branch off main, runout duct, drop in a branch]
related: [cad-guide-takeoff-draw, cad-guide-takeoff-add-fitting, cad-guide-takeoff-properties]
order: 260
---
# Add Branch

Draws a new branch that taps onto a straight.

## How to use it
1. Click **Add Branch**.
2. Click on the straight where the branch taps on.
3. Click where the branch runs. Click each turn. Turns snap to 15 degrees; hold {{key:Shift}} for any angle.
4. Press {{key:Enter}} to finish. {{key:Backspace}} takes the last point back and {{key:Esc}} stops.
5. The new branch is picked. Set its size in PROPERTIES.

## The cue
The leg you draw shows the same cue as [Duct](cmd:takeoff.duct): red with a Horizontal symbol when it is level, green with a Vertical symbol when it is plumb, the Perpendicular symbol at an exact 90 degree turn from the leg before, and its length and angle as words on a dimension and an arc.

## Tips
- The branch starts as a round duct about half the main's width, at least 6". Change it in PROPERTIES (Branch size).
- It taps at the main's height.
- Click a straight only. Anywhere else the message is "Click on a straight duct".
- Add Fitting has more kinds of branch: tee, Y, cross and different taps. See [Add Fitting](cmd:takeoff.addFitting).

## Where it is
{{ui:TAKEOFF › MODIFY › DUCT}} (in the menu)

{{show:takeoff.branch}}
