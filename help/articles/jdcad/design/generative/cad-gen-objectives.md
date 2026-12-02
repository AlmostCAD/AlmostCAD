---
program: jdcad
area: GENERATIVE DESIGN
kind: command
commands: [gen.objectives]
keywords: [minimize mass, maximize stiffness, safety factor, mass target, displacement limit]
related: [cad-guide-generative-design]
order: 130
---
# Objectives

Objectives sets what every outcome aims for: **Minimize Mass** (the lightest outcome whose least safety factor is about the one you type) or **Maximize Stiffness** (the stiffest outcome at about the mass target in each material).

## How to use it
1. Click **Objectives**.
2. Pick the **Objective**, then type the **Safety factor** (Minimize Mass, 1 to 20) or the **Mass target (lb)** (Maximize Stiffness).
3. Tick **Limit displacement** and type the **Displacement** if it may move no more than that.
4. Click **OK**.

## Good to know
- The safety factor is yield over the largest von Mises stress of the outcome's own shape, studied again in every load case.
- With Maximize Stiffness a displacement over the limit is shown, not chased: the mass is the ask.

## Where it is
{{ui:GENERATIVE DESIGN › DEFINE › DESIGN CRITERIA}}

{{show:gen.objectives}}
