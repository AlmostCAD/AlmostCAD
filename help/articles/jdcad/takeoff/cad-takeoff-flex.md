---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.flex]
keywords: [flexible duct, runout, diffuser connection, connect diffuser, feed diffuser, grille, hard runout, runout length, round runout, volume damper, balancing damper, manual damper]
related: [cad-guide-takeoff-connectors, cad-guide-takeoff-disconnect-delete, cad-takeoff-disconnect]
order: 230
---
# Flex

Runs flex from a diffuser or grille to the duct it comes off.

## How to use it
1. Click **Flex**, or pick the diffuser first and press {{key:F}}.
2. Click the diffuser or grille (skip this if it was picked).
3. Click the duct it comes off: a straight, or near the end of a duct. A line shows where the flex will go.

## Tips
- If you click something that is not a diffuser or a grille, a message says "Click a diffuser or a grille".
- If you click empty space for the duct, the message is "Click on a duct (a straight, or near its end)".
- If the diffuser was fed from another duct, the message says so: "D-1 was fed from R-1: it is fed from R-2 now".
- You can also drag the round connector at the diffuser's neck onto a duct. See [Connectors](help:cad-guide-takeoff-connectors).
- Off the end of a round duct, the flex goes straight onto the end: no cap and no spin-in are made or counted, and the duct's End row says Flex to the diffuser. Off the end of a rectangular duct, the end is capped and the flex comes off a spin-in in the cap.
- The checks flag flex that is longer than the limit in Takeoff Standards (Longest flex).
- To take a flex off but keep the runout, pick it and press {{key:Delete}}. **Flex Back** puts it on again.
- Flex runs straight off the spin-in. When the drawing shows a hard round runout first, pick the diffuser and type its length in **Runout** in PROPERTIES, such as 3'-0". The runout goes straight out from the duct toward the diffuser, at the neck's size, and the flex goes on from its end. Type 0 for flex only again.
- **Volume damper** in the same panel puts a volume damper in the runout or spin-in, or takes it out. When the duct line the flex comes off is the diffuser's own runout with a damper already in it, CHECK says the runout has two volume dampers: set the diffuser's Volume damper to No.

## Where it is
{{ui:TAKEOFF › MODIFY › DUCT}} · key {{key:F}} · right-click list on a diffuser (Flex to a Duct)

{{show:takeoff.flex}}
