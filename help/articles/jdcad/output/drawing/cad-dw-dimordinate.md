---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dimOrdinate]
keywords: [ordinate, ordinate dimension, dimordinate, dor, datum dimension, from a datum, baseline from origin, hanger locations, tap locations, x datum, y datum, coordinate dimension]
related: [cad-dw-dim, cad-dw-dimbaseline, cad-dw-dimspace, cad-dw-dimbreak]
order: 149
---
# Ordinate Dimension

Ordinate Dimension gives each point its distance from one origin, on a leader with the number at its end. Use it to locate taps, hangers or fittings along a run from a grid line or a duct end.

## How to use it
1. Click **Ordinate Dimension** (or type DOR on the sheet).
2. Click the origin: a point, or a spot on a line. On a duct plan it snaps the way Dimension does: duct center lines and walls, ends and bends, air devices, grid lines and walls.
3. If **Show 0 at the Origin** is on, click where the origin's 0 goes. With **By the Leader**, the way you take its leader sets the way it measures.
4. Click each point to dimension. Each one reads its distance from the origin. With **Line Up the Words** on, every point's words line up with the first words you placed: the 0 when Show 0 is on, else the first point's. After that, each point is one click.
5. Press {{key:Enter}} or **Done** when you are finished.

{{key:Esc}} goes back a step. With a point waiting for its words, it drops that point. Otherwise it starts over with a new origin. On the origin step, it ends the command.

## The dialog
- **Measure**:
  - **By the Leader** (the start): a leader going up or down measures across (X). One going to a side measures up and down (Y). The first one sets the way for the rest from that origin.
  - **Across (X)** or **Up and Down (Y)**: always that way.
- **Line Up the Words**: on to start. Turn it off to click where each point's words go.
- **Show 0 at the Origin**: on to start. Turn it off and the origin gets no 0 of its own.

## Good to know
- The leader runs square from the point. When the words sit off to one side, the leader jogs over to them.
- Words lined up on one row that crowd each other spread out along the row on their own, each leader jogged over to its words. A row that would run into the parts list or the title block slides clear of it.
- On a duct plan an ordinate stands on what it snapped to, so it follows the duct when it moves or is resized. If the duct is deleted, it keeps its last spot.
- Each ordinate is one step in Undo.
- Drag the words of a picked ordinate to move them, or drag its point's grip to another point. See [Dimension](help:cad-dw-dim).

## With AI control
An AI app connected through AI control adds ordinates the same way: an origin and the points to measure from it, across or up and down. Their numbers go in one row beside the part, 1/2" out from what they measure unless it gives another distance. See [AI control](help:suite-ai-control).

## Where it is
{{ui:DRAWING › DRAWING › DIMENSIONS}} · type DOR on the sheet

{{show:dw.dimOrdinate}}
