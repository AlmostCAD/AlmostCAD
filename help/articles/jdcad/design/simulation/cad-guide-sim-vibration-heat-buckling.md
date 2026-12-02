---
program: jdcad
area: SIMULATION
kind: guide
commands: [sim.newStudy, sim.support, sim.t.temperature, sim.t.convection, sim.solve, sim.result.mode, sim.result.temperature, sim.animate, sim.compare]
keywords: [vibration, natural frequency, modal, heat, thermal, thermal stress, buckling, solid study, fea, mesh]
related: [cad-sim-newstudy, cad-sim-support, cad-sim-mesh, cad-sim-contacts, cad-sim-settings, cad-guide-sim-shape-optimization, cad-guide-simulation]
order: 2
---
# Vibration, heat and buckling

Beyond a frame's stress check, SIMULATION studies solid bodies and frames for vibration, heat and buckling. Everything is solved on this PC, in the background: a window shows the progress, and **Cancel** stops it.

## A study of solid bodies
1. Click [New Study](cmd:sim.newStudy), pick the **Type** and **Solid bodies**, and click **OK**.
2. Add [Supports](cmd:sim.support) on faces, and loads: [Force](cmd:sim.force), [Pressure](cmd:sim.pressure), [Own Weight](cmd:sim.ownWeight).
3. Check the materials with [Study Materials](cmd:sim.materials). A body with no physical material is studied as A36 steel.
4. If bodies touch and may part or slide, set [Contacts](cmd:sim.contacts).
5. Set the element size with [Mesh Settings](cmd:sim.mesh) if the automatic one is too coarse.
6. Click [Solve](cmd:sim.solve). The bodies are cut into 10-node tetrahedra and solved; RESULTS opens with the part colored by the result.

Picked faces are kept with the design and found again when you solve, even after the model changes. If a face is gone, the solve leaves it out and says so.

## Vibration (Modal Frequencies)
- Each mode is a way the part or frame swings by itself, with its frequency in Hz, the lowest first. Keep a machine's running speed away from them.
- Pick a mode in the RESULTS panel's list. [Animate](cmd:sim.animate) swings it. Hover a mode to see how much of the mass moves with it along X, Y and Z.
- Set **Supports** to **None (free)** in New Study or [Study Settings](cmd:sim.settings) to study it floating: the first six modes are then about 0 Hz (it moving as a whole).

## Heat (Thermal, Thermal Stress)
- Add [Applied Temperature](cmd:sim.t.temperature), [Convection](cmd:sim.t.convection), [Heat Source](cmd:sim.t.heat), [Internal Heat](cmd:sim.t.internal) or [Radiation](cmd:sim.t.radiation). Something has to take the heat away: a temperature, convection or radiation.
- [Temperature](cmd:sim.result.temperature) and [Heat Flux](cmd:sim.result.flux) show the results.
- Thermal Stress solves the heat first, then the stress the change from the **Stress-free temperature** (70 °F unless changed) makes, with any loads and supports.

## Buckling (Structural Buckling)
- Solves the study's loads, then finds the multiples of them at which it buckles. Under 1 means it buckles under these loads.
- On a frame the members are each cut in eight so they can buckle between joints. A frame with nothing squeezed cannot buckle: the panel says so.
- Real parts buckle sooner than a perfect one: leave a margin.

## Reading and sharing results
- The legend at the top left gives the scale. [Probe](cmd:sim.probe) tags values on the part.
- [Compare](cmd:sim.compare) puts two studies side by side.
- **Report…** prints or saves a PDF with the numbers, the study and what it covers.

## What it does not do
The studies are linear and elastic: small moves, no yielding, no change of stiffness with temperature, no time (heat is steady). A sharp inside corner shows more stress the finer the mesh.
