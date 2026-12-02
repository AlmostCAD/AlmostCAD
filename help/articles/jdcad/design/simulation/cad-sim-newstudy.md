---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.newStudy]
keywords: [study type, static stress, modal frequencies, vibration, thermal, thermal stress, buckling, shape optimization, analysis]
related: [cad-guide-simulation, cad-guide-sim-vibration-heat-buckling, cad-guide-sim-shape-optimization, cad-sim-settings]
order: 5
---
# New Study

New Study starts a study of the design. Pick what kind of study it is and what it studies. A design can keep several studies; the browser's radio picks the one shown.

## How to use it
1. Click **New Study**.
2. Pick the **Type**:
   - **Static Stress**: how it holds under its loads: stress, safety factor, how far it moves.
   - **Modal Frequencies**: its natural frequencies (Hz) and how it moves at each, the lowest first.
   - **Thermal**: steady heat: the temperatures and the heat flowing.
   - **Thermal Stress**: steady heat first, then the stress the temperature change makes (with any loads).
   - **Structural Buckling**: the multiple of its loads at which it buckles, and how.
   - **Shape Optimization**: the stiffest shape for its loads that keeps a share of its mass.
3. Pick what it **Studies**: **The frame members** (Insert Frame's members) or **Solid bodies**. Thermal, Thermal Stress and Shape Optimization study solid bodies only.
4. For solid bodies you may click the **Bodies** to study. With none picked, every body shown is studied.
5. Modal Frequencies and Structural Buckling ask how many **Modes** to find (1 to 30). Modal Frequencies also asks about **Supports**: the study's supports, or **None (free)**.
6. Click **OK**.

A solid study is named after its type ("Modal Frequencies 1"). A frame's static study is "Frame study 1"; its other frame studies start "Frame modes" or "Frame buckling". The browser shows its type beside its name. Making it is one undo step.

## Where it is
{{ui:SIMULATION › SETUP › STUDY}}

{{show:sim.newStudy}}
