---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.spread]
keywords: [spread load, distributed load, uniform load, line load, pounds per foot, duct weight, pipe weight, trapeze]
related: [cad-guide-simulation, cad-sim-force]
order: 21
---
# Spread Load

Spread Load puts a load along members, in pounds per foot: the duct, pipe, cable tray or decking they carry.

## How to use it
1. Click **Spread Load**.
2. Click the members it lies on.
3. Type the **Load (lb/ft)**. It starts at 25.
4. Pick the **Direction**. It starts at Down.
5. Click **OK**.

The load shows as a row of yellow arrows along each member.

## Tips
- The members' own weight is added by [Own Weight](cmd:sim.ownWeight). Do not add it again here.
- To change the load, double-click it in the browser under **Loads**.

## Where it is
{{ui:SIMULATION › SETUP › LOADS}}

{{show:sim.spread}}
