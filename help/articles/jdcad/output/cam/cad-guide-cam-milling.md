---
program: jdcad
area: MANUFACTURE
kind: guide
commands: [cam.setup, cam.adaptive2d, cam.contour2d, cam.drill, cam.generate, cam.simulate, cam.post, cam.sheet]
keywords: [cam, cnc, mill, milling, toolpath, g-code, nc program, machining, manufacture]
related: [cad-cam-setup, cad-cam-tools, cad-cam-simulate, cad-cam-post, cad-guide-cam-turning]
order: 10
---
# Milling

MANUFACTURE turns the design into a program for a 3-axis CNC mill: a setup, the operations that cut it, a simulation on the stock, and the program for the machine's control, checked before it is saved. Pick **MANUFACTURE** in the workspace menu; it sits right after PRINT.

## 1. Make the setup
Click [Setup](cmd:cam.setup). Pick the machine, the material, where the program's zero sits (the WCS: the stock's top front left corner at the start) and the stock round the model. Pick the fixtures (vise jaws, clamps) so the simulation and the program check can tell when the tool or its holder would hit them. The stock and the WCS's axes are drawn on the model.

## 2. Add the operations, in the order they run
Each operation's dialog has the same sections: **TOOL** (the tool, coolant, speed and feed), **GEOMETRY** (what it cuts), **HEIGHTS** (clearance, retract, feed, top and bottom), **PASSES** (stepovers, stepdowns, stock to leave, direction) and **LINKING** (how it comes in: helix, ramp, leads). The toolpath is drawn while the dialog is open.

A typical plate:
1. [Face](cmd:cam.face) with the face mill: the top skimmed to the model.
2. [2D Adaptive](cmd:cam.adaptive2d) with a 1/4" or 1/2" end mill: the pockets cleared deep with light steps.
3. [2D Contour](cmd:cam.contour2d): the outside cut through in depths, with tabs to hold the part.
4. [Drill](cmd:cam.drill): a spot drill on every hole, then the drill for the holes of its size (Holes **By diameter**), peck or tap.
5. [2D Chamfer](cmd:cam.chamfer) for the edges, [Bore](cmd:cam.bore) or [Thread](cmd:cam.thread) for big and threaded holes, [Slot](cmd:cam.slot) for slots as wide as the tool.

For shaped parts, rough with [Adaptive Clearing](cmd:cam.adaptive3d) or [Pocket Clearing](cmd:cam.pocket3d) and finish with [Parallel](cmd:cam.parallel), [Contour](cmd:cam.contour3d) on steep walls and [Scallop](cmd:cam.scallop).

## 3. Check it
- The browser lists the setups and their operations in order: each row with its time, or a mark when it is out of date or has something to say. Double-click a row to edit it; right-click to generate, simulate, suppress, move it up or down, or delete it.
- [Generate](cmd:cam.generate) ({{key:Ctrl+G}}) works out what is out of date after the design changes.
- [Simulate](cmd:cam.simulate) plays the program on the stock with the tool and holder: cuts into the model, collisions, rapids into the stock and moves past the machine's travel are listed, and the stock left is measured against the model.

The model gouge check runs three times: as each toolpath is generated, in Simulate and on the posted program. A program that cuts through the part breaks a tool or scraps the part, so a move into the model (the tool less 0.002" all round) is an error each time, and Post Process asks before it saves a program its check finds errors in.

## 4. Post it
[Post Process](cmd:cam.post) writes the program for Generic Fanuc, Generic Haas, LinuxCNC or GRBL (inch, the program number, tool changes, the work offset, arcs, drilling cycles) and plays it back on the stock before it is saved. [Setup Sheet](cmd:cam.sheet) prints the tools and operations for the machine.

> Note: The speeds and feeds start at the material table's numbers for a rigid machine. Set your own in the [Tool Library](cmd:cam.tools), and run a new program the first time with the spindle off and the tool well above the part.
