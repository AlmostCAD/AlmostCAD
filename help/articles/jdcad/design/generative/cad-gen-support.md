---
program: jdcad
area: GENERATIVE DESIGN
kind: command
commands: [gen.support]
keywords: [constraint, fixed, pin, frictionless, support]
related: [cad-guide-generative-design]
order: 80
---
# Structural Constraints

Structural Constraints holds faces of the preserve geometry in the active load case: Fixed (the faces do not move), Pin (a round face held on its axis, free to turn unless Tangential) or Frictionless (held square to the faces, free to slide along them).

## How to use it
1. Click **Structural Constraints** (or pick Fixed, Pin or Frictionless from the LOAD CASES menu).
2. Click the faces.
3. Pick the **Type**; for Pin, tick **Radial**, **Axial** and **Tangential** as it is held.
4. Click **OK**.

## Good to know
- It is SIMULATION's own Supports dialog, kept in the load case.
- A face the design space covers still takes its constraint.

## Where it is
{{ui:GENERATIVE DESIGN › DEFINE › LOAD CASES}}

{{show:gen.support}}
