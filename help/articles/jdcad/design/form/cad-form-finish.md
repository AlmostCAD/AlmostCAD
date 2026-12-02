---
program: jdcad
area: DESIGN
kind: command
commands: [form.finish]
keywords: [finish form, convert, make body, leave form]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Finish Form

Finish Form makes the form a body and goes back to the model.

## How to use it
1. Click **Finish Form**.

## What you are told
A note says how many patches the body was made of, how long the conversion took and how close the body is to the smooth surface (for example "Form1: 24 patches in 152 ms, within 0.0167\" of the smooth surface"). The body is made of one smooth patch for each four-sided face of the form (a form with three-sided or many-sided faces is split finer first). Faces round a vertex with four edges are exact; near a vertex with three, five or more edges the patches follow the smooth surface closely and meet with one tangent plane at the vertex. [Convert Accuracy](cmd:form.accuracy) makes them closer.

A form with open edges becomes a surface body (the note ends "(a surface: it has open edges)"): it has an area and no volume, and the SURFACE tab's tools work on it ([Thicken](cmd:form.thicken) the form, or [Stitch](cmd:surf.stitch) it with other surfaces, for a solid). To get a solid straight from the form, close it first (Fill Hole, Bridge, Weld Vertices) or give it a thickness (Thicken).

## Where it is
{{ui:DESIGN › FORM › FINISH}}

{{show:form.finish}}
