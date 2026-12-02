---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.t.radiation]
keywords: [emissivity, radiant, black body]
related: [cad-guide-sim-vibration-heat-buckling, cad-sim-t-temperature]
order: 34
---
# Radiation

Radiation lets faces trade heat with their surroundings as a gray body.

## How to use it
1. Click **Radiation** (in the menu under the THERMAL group name).
2. Click the faces that radiate.
3. Type the **Emissivity**: more than 0 up to 1 (polished metal is low, black paint about 0.9).
4. Type the **Ambient (°F)**: the surroundings' temperature.
5. Click **OK**.

Radiation is worked out in passes (it depends on the temperature it finds), so a study with it takes a little longer.

Thermal loads are for Thermal and Thermal Stress studies; the THERMAL group is greyed in the others. They show as orange tints and arrows on their faces. Double-click one in the browser under **Thermal Loads** to change it.

## Where it is
{{ui:SIMULATION › SETUP › THERMAL}}

{{show:sim.t.radiation}}
