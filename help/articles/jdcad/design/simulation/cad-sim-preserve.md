---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.preserve]
keywords: [keep, preserve, mounting face, bolt hole]
related: [cad-guide-sim-shape-optimization]
order: 50
---
# Preserve Region

Preserve Region is material the shape optimizer must keep: bolt holes, mounting faces, where parts meet.

## How to use it
1. Click **Preserve Region**.
2. Pick the **Region**: **Around faces** (click the faces and type the **Distance** to keep around them) or **Whole bodies** (click the bodies).
3. Click **OK**.

The faces that loads and supports are on are always kept, without a region.

It is for Shape Optimization studies; the SHAPE group is greyed in the others.

## Where it is
{{ui:SIMULATION › SETUP › SHAPE}}

{{show:sim.preserve}}
