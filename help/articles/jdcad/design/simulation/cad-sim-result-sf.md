---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.result.sf, sim.result.stress, sim.result.deflection, sim.result.forces, sim.moved, sim.report]
keywords: [safety factor, stress, deflection, axial force, compression, tension, deformed shape, legend, report, results]
related: [cad-guide-simulation, cad-sim-solve]
order: 50
---
# Results

The RESULTS tab colors the members by the result you pick. The legend at the top left of the canvas shows the scale.

## Results
| Button | What the colors show |
| --- | --- |
| Safety Factor | Red under 1: the member yields or buckles. Yellow under 1.67, the margin AISC asks for. Green 1.67 and over. |
| Stress | The largest edge stress along each member, in ksi. |
| Displacement | How far each part of the frame moves, in inches. |
| Forces | The force along each member: blue squeezed (compression), red pulled (tension). |

## The RESULTS panel
- The least safety factor of the frame, in its color, and what sets it: the member, where, and why.
- The members, the lowest safety factor first. Click one to see its safety factor, grade, stress, sag, how far it moves, its tension or compression, its buckling safety factor, bending and shear.

## Display and report
- **Deformed Shape** shows the frame moved by the loads, dashed, drawn larger so you can see it. It is on after you solve. Click it to hide it, and again to show it.
- **Report…** prints the results, or saves them as a PDF: each member's results, the supports and loads, and the grades with their sources.
- **Finish Results** goes back to SETUP.

## Where it is
{{ui:SIMULATION › RESULTS › RESULTS}}

{{show:sim.result.sf}}
