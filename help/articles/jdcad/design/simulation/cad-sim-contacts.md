---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.contacts]
keywords: [bonded, separation, sliding, contact, touching bodies]
related: [cad-guide-sim-vibration-heat-buckling]
order: 45
---
# Contacts

Contacts sets how two solid bodies that touch act on each other.

## How to use it
1. Click **Contacts**.
2. Click the two bodies that touch.
3. Pick the **Type**:
   - **Bonded**: they act as one where they touch. Every touching pair is bonded unless set here.
   - **Separation**: they push on each other but may part.
   - **Sliding**: they stay together but slide freely along the faces.
4. Click **OK**.

Separation is worked out in passes: where the bodies pull apart they let go, and the solve again. The RESULTS panel says how many node pairs parted.

## Where it is
{{ui:SIMULATION › SETUP › CONTACTS}}

{{show:sim.contacts}}
