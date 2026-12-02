---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.t.convection]
keywords: [film coefficient, air flow, cooling, heat transfer coefficient]
related: [cad-guide-sim-vibration-heat-buckling, cad-sim-t-temperature]
order: 31
---
# Convection

Convection is air or water carrying heat off a face (or onto it).

## How to use it
1. Click **Convection**.
2. Click the faces air or water flows over.
3. Type the **Film coefficient (BTU/hr·ft²·°F)**: still air about 1, moving air 2 to 20, water 50 to 2,000.
4. Type the **Ambient (°F)**: the temperature of the air or water.
5. Click **OK**.

Thermal loads are for Thermal and Thermal Stress studies; the THERMAL group is greyed in the others. They show as orange tints and arrows on their faces. Double-click one in the browser under **Thermal Loads** to change it.

## Where it is
{{ui:SIMULATION › SETUP › THERMAL}}

{{show:sim.t.convection}}
