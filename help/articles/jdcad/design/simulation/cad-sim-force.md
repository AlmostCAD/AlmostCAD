---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.force]
keywords: [force, load, point load, weight, push, pull, pounds]
related: [cad-guide-simulation, cad-sim-pressure, cad-sim-support]
order: 20
---
# Force

Force puts a load on the model, in pounds. On a frame it goes on joints or points along members; on solid bodies it is spread over faces by their area.

## On a frame
1. Click **Force**.
2. Click joints, or points along members. Each spot picked takes the whole force.
3. Type the **Force (lb)** and pick the **Direction**: Down, Up, +X, -X, +Y or -Y.
4. Click **OK**.

## On solid bodies
1. Click **Force**.
2. Click the faces it pushes on.
3. Type the **Force (lb)**. It is the whole force, spread over the faces by their area.
4. Pick the **Direction**: **Normal (into the faces)**, Down, Up, +X, -X, +Y or -Y.
5. Click **OK**. Yellow arrows show it on the faces.

Force is greyed in studies that take no loads (Modal Frequencies, Thermal). The fields take parameters and expressions.

## Where it is
{{ui:SIMULATION › SETUP › LOADS}}

{{show:sim.force}}
