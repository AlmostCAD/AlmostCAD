---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.pressure]
keywords: [psi, pressure load, duct pressure, tank, static pressure]
related: [cad-sim-force, cad-guide-sim-vibration-heat-buckling]
order: 22
---
# Pressure

Pressure pushes square into faces of solid bodies, in psi. A negative pressure pulls.

## How to use it
1. Click **Pressure**.
2. Click the faces it presses on. A duct's or a tank's pressure goes on its inside faces.
3. Type the **Pressure (psi)**. It cannot be 0.
4. Click **OK**.

Pressure is for solid studies that take loads (Static Stress, Thermal Stress, Structural Buckling, Shape Optimization). On a frame use Spread Load.

## Where it is
{{ui:SIMULATION › SETUP › LOADS}}

{{show:sim.pressure}}
