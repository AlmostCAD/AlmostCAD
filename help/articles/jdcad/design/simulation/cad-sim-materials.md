---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.materials]
keywords: [grade, steel grade, a36, a992, aluminum, stainless, material, yield strength]
related: [cad-guide-simulation, cad-guide-sim-vibration-heat-buckling]
order: 60
---
# Study Materials

Study Materials sets what each frame member or solid body is studied as: its stiffness, its yield strength and, for heat, its conductivity, specific heat and expansion.

## How to use it
1. Click **Study Materials**. Members or bodies you picked first are already in it.
2. Click the members (a frame study) or the bodies (a solid study).
3. Pick the **Grade** (frames) or **Material** (solid bodies). **As modeled** goes back to the body's physical material; a body with none is studied as A36 steel.
4. Click **OK**.

For solid bodies the line under the list says the material's stiffness, yield strength, conductivity and expansion. A material with no yield strength gives no safety factor. The choice belongs to the study: the body's physical material does not change.

## Where it is
{{ui:SIMULATION › SETUP › STUDY}}

{{show:sim.materials}}
