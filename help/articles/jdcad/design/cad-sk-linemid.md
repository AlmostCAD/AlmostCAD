---
program: jdcad
area: DESIGN
kind: command
commands: [sk.lineMid]
keywords: [midpoint line, center line, centered line, symmetric line]
related: [cad-sk-line, cad-sk-c-midpoint, cad-guide-sketch-curves-text]
order: 101
---
# Midpoint Line

Midpoint Line draws a line from a middle point out to both sides, the same length each way.

## How to use it
1. In a sketch, click **Midpoint Line**. It is in the menu under **CREATE** in the SKETCH tab, after [Line](cmd:sk.line).
2. Click the midpoint. Click an existing point to center the line on it.
3. Move the cursor and click one end. The other end goes the same distance the other way.

## Typing a size
A **Length** box (the whole length) and an **Angle** box follow the cursor. Type either and press {{key:Enter}}. A typed length becomes a length dimension.

## What it adds for you
The line, and a midpoint constraint that keeps the midpoint in the middle. A line drawn level or plumb gets a horizontal or vertical constraint.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.lineMid}}
