---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.support]
keywords: [support, constraint, fixed, pinned, pin, roller, frictionless, boundary condition, hold, anchor]
related: [cad-guide-simulation, cad-sim-force, cad-guide-sim-vibration-heat-buckling]
order: 10
---
# Supports

Supports hold the model. A frame study holds joints; a study of solid bodies holds faces. Every study needs at least one, except a Thermal study (it takes none) and a Modal Frequencies study set to **None (free)**.

## On a frame
1. Click **Supports**.
2. Click the joints to hold. The joint under the pointer lights up. Click a joint again to take it out.
3. Pick the **Type**: **Fixed** (the joint does not move or turn), **Pinned** (it does not move but is free to turn) or **Roller** (it only rests on what it is on; pick what it **Rests On**).
4. Click **OK**.

A joint holds one support. A new support on it takes the place of the old one.

## On solid bodies
1. Click **Supports**.
2. Click the faces it holds.
3. Pick the **Type**:

| Type | What it means |
| --- | --- |
| Fixed | The faces do not move. |
| Pin | A round face (a hole, a pin) held on its axis. Tick what it holds: **Radial** (toward the axis), **Axial** (along it), **Tangential** (around it). Left free to turn unless Tangential is ticked. |
| Frictionless | Held square to the faces, free to slide along them. |

4. Click **OK**. The faces are tinted blue and a support mark sits on them.

## Tips
- Open the menu under the SUPPORTS group name for the three types of the study shown.
- To change a support, double-click it in the browser under **Supports**. Right-click it to delete it.
- A pin with nothing holding the turn leaves the part free to spin: the solve says the part can move freely.

## Where it is
{{ui:SIMULATION › SETUP › SUPPORTS}}

{{show:sim.support}}
