---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.t.heat]
keywords: [heat flux, btu, heat input]
related: [cad-guide-sim-vibration-heat-buckling, cad-sim-t-temperature]
order: 32
---
# Heat Source

Heat Source puts heat into the part through faces, in BTU/hr in all, spread by their area.

## How to use it
1. Click **Heat Source**.
2. Click the faces the heat goes in by.
3. Type the **Heat (BTU/hr)**. A negative number takes heat out. It cannot be 0.
4. Click **OK**.

Thermal loads are for Thermal and Thermal Stress studies; the THERMAL group is greyed in the others. They show as orange tints and arrows on their faces. Double-click one in the browser under **Thermal Loads** to change it.

## Where it is
{{ui:SIMULATION › SETUP › THERMAL}}

{{show:sim.t.heat}}
