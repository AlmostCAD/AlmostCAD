---
program: jdcad
area: SIMULATION
kind: guide
commands: [sim.newStudy, sim.support, sim.force, sim.spread, sim.ownWeight, sim.ends, sim.solve, sim.finish]
keywords: [simulation, frame study, stress, safety factor, load, deflection, will it hold, beam check, column check, rack, stand, trapeze, structural check, fea]
related: [cad-sim-support, cad-sim-force, cad-sim-spread, cad-sim-ends, cad-sim-solve, cad-sim-result-sf, cad-sim-materials]
order: 1
---
# Check a frame in SIMULATION

SIMULATION tells you how a frame holds under its loads: how hard each member works, how far it bends, and how close it comes to yielding or buckling. It checks the frame members you built with Insert Frame (DESIGN › STEEL › CREATE).

## Before you start
- Build the frame with [Insert Frame](cmd:fr.insert). Members that meet end to end, or where one member's end lands on another, are joined there.
- Insert Frame points a shape's depth straight out of the sketch's plane. A W beam drawn on the XZ plane (the front) lies on its side until you set its **Rotation** to 90 deg. The RESULTS panel says when a member bends about its weak axis.
- Switch to SIMULATION from the workspace menu at the top left of the ribbon.
- The browser shows the studies. Click and drag in the canvas as in DESIGN.

## Set up the study
1. Click [New Study](cmd:sim.newStudy). Leave the **Type** at Static Stress and **Studies** at The frame members, and click **OK**. The browser shows "Frame study 1" with its Members. Dots mark the joints. (For vibration, heat, buckling and solid bodies see [Vibration, heat and buckling](help:cad-guide-sim-vibration-heat-buckling).)
2. Click [Supports](cmd:sim.support). Click the joints that hold the frame, like the column bases. Pick the **Type**: Fixed, Pinned or Roller. Click **OK**.
3. Click [Force](cmd:sim.force) for a weight at one spot. Click a joint, or a point on a member. Type the **Force (lb)** and pick the **Direction**. Click **OK**.
4. Click [Spread Load](cmd:sim.spread) for weight along a member, like duct or pipe on a trapeze. Click the members, type the **Load (lb/ft)** and click **OK**.
5. If a member is bolted at an end instead of welded, click [Pinned Ends](cmd:sim.ends) and click near that end.
6. [Own Weight](cmd:sim.ownWeight) is on in a new study. The members' own weight is added.

Each change is one undo step. Supports show in blue at their joints. Loads show as yellow arrows.

## Solve and read the results
1. Click [Solve](cmd:sim.solve). The RESULTS tab opens.
2. The members are colored by their safety factor. Red is under 1: the member yields or buckles. Yellow is under 1.67, the margin AISC asks for. Green is 1.67 and over.
3. The RESULTS panel on the right gives the least safety factor, where it is and why. When the margin is short, it also says what would help. Click a member in the list to see its stress, sag, how far it moves and its axial force.
4. Click **Stress**, **Displacement** or **Forces** to color the frame by those instead. The legend at the top left shows the scale.
5. **Deformed Shape** is on after you solve. It shows the frame moved by the loads, dashed, drawn larger so you can see it. Click it to hide it.
6. Click **Report…** to print the results or save them as a PDF.
7. Click **Finish Results** to go back to SETUP.

If you change the study or the frame after solving, the panel says the results are out of date. Click **Solve Again**.

## What it checks
It checks yielding (bending, axial force and shear) and column buckling. It does not check a beam's sideways buckling, thin walls and flanges buckling, welds, bolts or connections. Check those yourself, or have an engineer look at it.

## Where it is
{{ui:SIMULATION › SETUP}}
