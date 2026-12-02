---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.t.temperature]
keywords: [fixed temperature, heater, hot plate, deg f]
related: [cad-guide-sim-vibration-heat-buckling, cad-sim-t-convection]
order: 30
---
# Applied Temperature

Applied Temperature holds faces at a temperature, in °F: a heater plate, a chilled wall.

## How to use it
1. Click **Applied Temperature**.
2. Click the faces held at the temperature.
3. Type the **Temperature (°F)** (above absolute zero, -459.67 °F).
4. Click **OK**.

Thermal loads are for Thermal and Thermal Stress studies; the THERMAL group is greyed in the others. They show as orange tints and arrows on their faces. Double-click one in the browser under **Thermal Loads** to change it.

## Where it is
{{ui:SIMULATION › SETUP › THERMAL}}

{{show:sim.t.temperature}}
