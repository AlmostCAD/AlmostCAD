---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.obstacle]
keywords: [keep out, obstacle, clearance, no go]
related: [cad-guide-sim-shape-optimization]
order: 51
---
# Obstacle Region

Obstacle Region keeps space empty: a bolt's clearance, a duct's path, another part.

## How to use it
1. Draw a body where nothing may go.
2. Click **Obstacle Region** and click that body.
3. Click **OK**.

The obstacle body is not studied itself; the shape stays out of it.

It is for Shape Optimization studies; the SHAPE group is greyed in the others.

## Where it is
{{ui:SIMULATION › SETUP › SHAPE}}

{{show:sim.obstacle}}
