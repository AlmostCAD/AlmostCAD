---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.addHanger, dw.addHanger]
keywords: [add hanger, place hanger, extra hanger, hanger by hand, support here, hang here]
related: [cad-guide-takeoff-hangers, cad-takeoff-layouthangers]
order: 277
---
# Add Hanger

Puts a hanger on a duct where you click. It is placed by hand: Lay Out Hangers keeps it.

## How to use it
1. Click **Add Hanger**. The hint says "Click on a duct where a hanger goes: one each click (Esc stops)".
2. Click on a straight or a transition where the hanger goes.
3. It is added and picked, and PROPERTIES shows what it is.
4. Click again for the next one. Press **Esc** to stop.

Each hanger is one step in Undo.

## Good to know
- Click on a straight or a transition only. Anywhere else the message is "Click on a straight or a transition".
- Its size, rods and strut are worked out from its duct, the same way Lay Out Hangers sizes them.
- To move it later, type in **Along the line** in PROPERTIES.
- In DRAWING it is in {{ui:DRAWING › DUCT › HANGERS}}: click on a duct on a duct plan.

## Where it is
{{ui:TAKEOFF › MODIFY › HANGERS}}

{{show:takeoff.addHanger}}
