---
program: jdcad
area: GENERATIVE DESIGN
kind: command
commands: [gen.preserve]
keywords: [keep, preserve, mounting, bolt pad]
related: [cad-guide-generative-design]
order: 30
---
# Preserve Geometry

Preserve Geometry is the bodies every outcome keeps whole: where the part bolts on and where its loads go in. Structural constraints and loads go on their faces.

## How to use it
1. Model each place the part must have as a simple body: a pad, a block, a ring around a bolt hole.
2. Click **Preserve Geometry**.
3. Click the bodies in the canvas. They show green while the dialog is open.
4. Click **OK**.

## Good to know
- Without a [Starting Shape](cmd:gen.start) the outcomes grow in the box around the preserve geometry.
- A body cannot be preserve and obstacle geometry both.

## Where it is
{{ui:GENERATIVE DESIGN › DEFINE › DESIGN SPACE}}

{{show:gen.preserve}}
