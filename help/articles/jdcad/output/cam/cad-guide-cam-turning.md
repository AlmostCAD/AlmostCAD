---
program: jdcad
area: MANUFACTURE
kind: guide
commands: [cam.setupTurn, cam.tface, cam.trough, cam.tfinish, cam.tgroove, cam.tthread, cam.tdrill, cam.tpart]
keywords: [lathe, turning, cnc lathe, shaft, od turning, threading, part off, g76]
related: [cad-cam-setup-turn, cad-cam-simulate, cad-cam-post, cad-guide-cam-milling]
order: 11
---
# Turning

MANUFACTURE's **TURNING** tab makes programs for a 2-axis CNC lathe: the part turned from a bar, its X in diameters, Z along the spindle.

## 1. Make the turning setup
Click [Turning Setup](cmd:cam.setupTurn). Pick the lathe and the material, the **Spindle Axis** (the direction from the part's back, in the chuck, to its front) and where Z 0 sits (the model's front face at the start). The bar is the part's largest diameter plus twice the radial offset (taken on the radius), longer at the front by the front offset (what facing takes off) and at the back by the grip.

## 2. Add the operations
1. [Face](cmd:cam.tface): the front of the bar back to the part's front face.
2. [Profile Roughing](cmd:cam.trough) with the 80° insert: depths of cut along the part, then one pass along the profile leaving the finishing stock.
3. [Profile Finishing](cmd:cam.tfinish) with the 35° insert: the front face and the profile in one pass.
4. [Groove](cmd:cam.tgroove): the grooves the turning inserts cannot reach (walls steeper than their trailing angle), plunged and finished with the grooving blade.
5. [Thread](cmd:cam.tthread): a single point thread, its size from the thread library (blank: the one that fits the diameter).
6. [Drilling](cmd:cam.tdrill) on center, and [Part](cmd:cam.tpart) to cut the part off at its back.

Turning speeds are constant surface speed (SFM) held under the lathe's top speed, feeds are per revolution; a drill and the threading run at a fixed speed.

## 3. Check and post
[Simulate](cmd:cam.simulate) turns the bar: the stock left is measured every 0.002" along the part against the model (the thread is left out of the measure, and so are the inside corners the nose radius rounds), cuts under the model's profile, the chuck (its jaws hold the grip: as much of the Back Offset as they are long) and rapids into the bar are checked. [Post Process](cmd:cam.post) writes the program for the Generic Fanuc lathe post (G20, G96 and G50, T0101-style tools and offsets, G76 threading, G74 pecking) and checks it the same way.
