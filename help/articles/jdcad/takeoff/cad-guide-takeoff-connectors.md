---
program: jdcad
area: TAKEOFF
kind: guide
commands: []
keywords: [connect, join duct, orange ring, plus, open end, drag end, snap, tap onto duct, connect to box, connect to diffuser, drop to grille, alt, free end, let go over panel, drag stuck]
related: [cad-guide-takeoff-pick, cad-guide-takeoff-draw, cad-takeoff-disconnect, cad-takeoff-flex, cad-guide-takeoff-two-systems]
order: 80
---
# Connectors

Every duct end, every box inlet and discharge, and every diffuser neck is a connector. You connect things by dragging one connector onto another thing.

## What the rings mean
- An **orange ring with a plus** is a free connector: a cap, an open end, a box side or a device with nothing on it.
- A **small gray dot** is a connected one.

The connectors show on what is picked and on what is under the pointer.

## Drag a connector
1. Move the pointer over a connector. The hint says what it does.
2. Press and drag. A line follows the pointer, and the duct is drawn as it will be.
3. When the hint says what it connects to, let go.

| You drag | Onto | What happens |
| --- | --- | --- |
| A duct end | A duct | It taps onto that duct. |
| A duct end | Another free end | The two become one line. |
| A duct end | A box side | The duct goes into the box. |
| A duct end | A diffuser | A drop to it: hard duct, no flex. |
| A duct end | A grille | A drop to it. |
| A duct end | A sidewall grille or register | It sits on the duct's end, standing up. A grille already in the ceiling on a collar stays in the ceiling: the duct turns down to it. |
| A duct end | Nothing | The end moves there. |
| A diffuser's neck | A duct, or a duct's end | Flex from there. |
| A diffuser's neck | Anywhere else | The diffuser moves. |
| A box's inlet or discharge | A duct's free end | That duct runs into the box. |

Hold {{key:Alt}} while you drag a duct end. It only moves. Nothing connects. {{key:Esc}} stops.

If you let go over a panel (PROPERTIES, the browser), nothing changes: you cannot see what is under it. Pan the view so the target is clear, then drag again. A piece dragged over a panel goes back where it was the same way.

A sidewall grille or register is one whose schedule line says "sidewall", "S/W" or "duct mount", or gives a 300-series (or 270-series) model number ending in F, FL or FS. To flex to a diffuser instead of a drop, drag the diffuser's neck onto the duct, or use [Flex](cmd:takeoff.flex).

## Click a connector
- A click on a **free duct end** starts [Duct](cmd:takeoff.duct) from it. The new duct carries the line on.
- A click on a **diffuser neck** starts [Flex](cmd:takeoff.flex) from it.
- A click on a **connected** end says "R-1's end is connected: drag it onto something else, or Disconnect it to draw on from it". Use [Disconnect](cmd:takeoff.disconnect) first.

## Move a connection
Drag a connected end onto something else. The hint line says what it will connect to. Use [Disconnect](cmd:takeoff.disconnect) when you only want it to let go.

## Tips
- Connecting a duct to a line of another system changes the system. See [Two systems joining](help:cad-guide-takeoff-two-systems).
- Pasted copies come in unconnected. Drag their ends onto a duct.
- If a connection cannot be made, a message says why and the end stays where it was.
