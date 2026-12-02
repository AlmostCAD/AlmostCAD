---
program: jdcad
area: DESIGN
kind: command
commands: [derive]
keywords: [derive, bring bodies from another design, copy sketch from another design, shared parameters, base part]
related: [cad-insert-design, cad-xref-update, cad-xref-break]
order: 77
---
# Derive

Derive brings bodies, sketches and parameters of another design into this one, linked: they update when that design changes.

## How to use it
1. Click **Derive** (open the menu under **UTILITIES › IMPORT**).
2. Pick the design file. AlmostCAD builds it and lists what it has under **BODIES**, **SKETCHES** and **PARAMETERS**. Its bodies are ticked to start.
3. Tick what you want.
4. Click **OK**.

## What comes in
- **Bodies**: in one Derive step, where they are in that design.
- **Sketches**: a sketch each, on the plane it is on there, named with "(derived)" after its name. Its curves come as they stand; its dimensions do not (they belonged to the other design).
- **Parameters**: user parameters with their value there, named as there (a number is added when the name is taken).

## Good to know
- [Get Latest](cmd:xref.update) and opening this design bring changes in; double-click the step to change what is ticked.
- [Break Link](cmd:xref.break) (or right-click the step) keeps what is here and stops the updates.
- It is one undo step.

## Where it is
{{ui:DESIGN › UTILITIES › IMPORT}}

{{show:derive}}
