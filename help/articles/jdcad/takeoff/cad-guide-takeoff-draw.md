---
program: jdcad
area: TAKEOFF
kind: guide
commands: []
keywords: [draw duct, add duct, new run, extend duct, add branch, split duct, add flex, add damper, fix missing duct, missing run, type a length, typed length, fill between two ends, f2e, join two ends]
related: [cad-takeoff-duct, cad-takeoff-extend, cad-takeoff-branch, cad-takeoff-split, cad-takeoff-flex, cad-takeoff-accessory, cad-takeoff-fill, cad-guide-takeoff-connectors, cad-guide-takeoff-add-fitting, cad-guide-draw-duct-on-sheet]
order: 90
---
# Draw, extend, branch, split and flex

The engine builds the duct from the drawing. When it missed some, or you want to change the run, you draw it yourself. Everything you draw is built as real duct, with its elbows, and every step is one step in Undo.

## Draw new duct
1. Click [Duct](cmd:takeoff.duct) in {{ui:TAKEOFF › MODIFY › DUCT}}. The **DUCT** window opens.
2. Type the **Size**: 16x12, 10Ø or 36x28 FO.
3. Pick the **System**: Supply, Return, Exhaust, Outside air or Transfer. It starts as 12x10 and Supply, then keeps what you used last.
4. Click where it starts. On a duct, it taps on. Near an open end, it carries that line on. Anywhere else, it starts free.
5. Click each turn. Turns snap to 15 degrees. Hold {{key:Shift}} for any angle.
6. To finish, click on a duct, an open end, a box, a unit or an air device. Or press {{key:Enter}} to end it free.

{{key:Backspace}} takes the last point back. {{key:Esc}} stops, and nothing is drawn.

### Type a length
Instead of clicking a turn, type its length and press {{key:Enter}}. The point goes that far along, the way the pointer points: 10' 6", 3'-4" and 42" all work, and a number on its own is inches. Add **<** and an angle for the way too: **10'<45** goes 10' at 45°, in degrees from the plan's right, counter-clockwise. This works in Extend and Add Branch too.

## Carry a duct on from its end
1. Pick the end cap, or the straight at the end. You can also click a free connector (the orange ring).
2. Press {{key:E}}, or click [Extend](cmd:takeoff.extend).
3. Click each turn and finish as above.

It only works at a capped or open end.

## Tap a new branch on a straight
1. Click [Add Branch](cmd:takeoff.branch) in the DUCT menu.
2. Click on the straight where it taps on.
3. Click where the branch runs, and each turn. Press {{key:Enter}} to finish.
4. The new branch is picked. In PROPERTIES, change its **Branch size**. It starts as a round duct about half the main's width, at least 6".

For a tee, a Y or a cross, use [Add Fitting](help:cad-guide-takeoff-add-fitting).

## Join two open ends
1. Click [Fill Between Two Ends](cmd:takeoff.fill) in the DUCT menu.
2. Click an open or capped end, then the end to join it to. The duct that would join them is shown while you point.
3. Click. The two lines are now one: a straight or a jog when the ends are in line, an elbow where their lines cross, else square turns round, at the first end's size.

## Split a straight
1. Click [Split](cmd:takeoff.split).
2. Click the straight where it should split.
3. Pick one of the two pieces. Change its size or height in PROPERTIES.

## Run flex to a diffuser
1. Pick the diffuser or grille and press {{key:F}}, or click [Flex](cmd:takeoff.flex).
2. Click the duct it comes off: a straight, or near the end of a duct.

If the diffuser was fed from another duct, a message tells you, for example "D-1 was fed from R-1: it is fed from R-2 now". The checks flag flex longer than **Longest flex** in [Takeoff Standards](help:cad-guide-takeoff-standards).

## Put a damper in a straight
1. Click [Add Accessory](cmd:takeoff.accessory).
2. Click on the straight.
3. In PROPERTIES, change **Type** to an access door, a splitter, a fire damper, a backdraft damper or another damper. Change **Length** if you need to.

## Tips
- The hint line shows the length of the leg and what a click does, for example "joins R-2" or "flex to D-1".
- A duct started on another duct takes its system. One started in the open takes the system of what it ends on.
- After you draw, press **Next Problem** to see if anything is left open. See [Checks and problems](help:cad-guide-takeoff-checks).
