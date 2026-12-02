---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.solve]
keywords: [solve, run, analyze, calculate, results]
related: [cad-guide-simulation, cad-sim-result-sf]
order: 40
---
# Solve

Solve works out how the frame holds: each member's stress, its safety factor against yield and buckling, and how far the frame moves. Then the RESULTS tab opens.

## How to use it
1. Set up the study: supports, and loads or Own Weight.
2. Click **Solve**.

If the study cannot be solved, a message says why. For example: "The frame is not held anywhere: add a support". If part of the frame is free to slide or turn, the message names the joint and the way it can move.

## Tips
- Results are not saved with the design. Solve again after you open it.
- After a change to the study or the frame, the RESULTS panel says the results are out of date. Click **Solve Again** there.

## Where it is
{{ui:SIMULATION › SETUP › SOLVE}}

{{show:sim.solve}}
