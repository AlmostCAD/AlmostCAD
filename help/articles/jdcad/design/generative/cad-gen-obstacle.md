---
program: jdcad
area: GENERATIVE DESIGN
kind: command
commands: [gen.obstacle]
keywords: [obstacle, keep out, clearance, offset, bolt access]
related: [cad-guide-generative-design]
order: 40
---
# Obstacle Geometry

Obstacle Geometry is the bodies the outcomes stay out of: a bolt and its wrench, a duct, a moving part, the floor.

## How to use it
1. Model the space to keep clear as bodies.
2. Click **Obstacle Geometry**.
3. Click the bodies (they show red), and type the **Offset**: how far beyond them the outcomes also stay away (0 for none).
4. Click **OK**.

## Good to know
- Put a cylinder through each bolt hole of the preserve geometry so the outcome leaves the bolt's way open.
- The offset is the study's, for every obstacle.

## Where it is
{{ui:GENERATIVE DESIGN › DEFINE › DESIGN SPACE}}

{{show:gen.obstacle}}
