---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.settings]
keywords: [modes, number of modes, free free, target mass, reference temperature, stress free temperature]
related: [cad-guide-sim-vibration-heat-buckling, cad-guide-sim-shape-optimization]
order: 8
---
# Study Settings

Study Settings changes what a study type asks for after it is made.

| Study | Settings |
| --- | --- |
| Modal Frequencies | **Modes** (1 to 30) and **Supports**: the study's supports, or **None (free)** |
| Structural Buckling | **Modes** (1 to 30) |
| Thermal Stress | **Stress-free temperature (°F)**: the temperature it has no stress at |
| Shape Optimization | **Target mass (%)** (5 to 95) and **Steps (most)** (5 to 400) |

Click **OK** to keep the change (one undo step). It is greyed for Static Stress and Thermal studies.

## Where it is
{{ui:SIMULATION › SETUP › STUDY}}

{{show:sim.settings}}
