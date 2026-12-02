---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.ends]
keywords: [pinned end, bolted end, release, moment release, hinge, simple connection]
related: [cad-guide-simulation, cad-sim-support]
order: 30
---
# Pinned Ends

Pinned Ends marks member ends that are bolted, not welded. A pinned end turns freely, so the member carries no bending through that joint.

## How to use it
1. Click **Pinned Ends**.
2. Click a member near the end to pin. Click near the other end too to pin both.
3. To pin both ends with one click, set **Ends** to Both ends.
4. Click **OK**.

A pinned end shows as a small blue ring near the end of the member.

## Tips
- A beam pinned at both ends on its columns is checked as a simple beam.
- To take the pins off, right-click the member under **Pinned Ends** in the browser and click **Not Pinned**.

## Where it is
{{ui:SIMULATION › SETUP › ENDS}}

{{show:sim.ends}}
