---
program: jdcad
area: GENERATIVE DESIGN
kind: command
commands: [gen.moment]
keywords: [moment, torque, twist, in-lb]
related: [cad-guide-generative-design]
order: 110
---
# Moment

Moment puts a twist in inch-pounds on faces of the preserve geometry, in the active load case, about an axis through the faces' middle.

## How to use it
1. Click **Moment**.
2. Click the faces.
3. Type **Moment (in·lb)** and pick the **Axis** (+X, -X, +Y, -Y, +Z, -Z: the right-hand rule, the thumb along the axis).
4. Click **OK**.

## Good to know
- The moment is spread over the faces by their area and adds no push or pull of its own.

## Where it is
{{ui:GENERATIVE DESIGN › DEFINE › LOAD CASES}}

{{show:gen.moment}}
