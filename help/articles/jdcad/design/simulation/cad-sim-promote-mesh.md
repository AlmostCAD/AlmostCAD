---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.promoteMesh]
keywords: [promote, mesh body, shape to design, optimized shape, convert mesh]
related: [cad-sim-promote, cad-guide-sim-shape-optimization]
order: 131
---
# Promote to Mesh Body

Promote to Mesh Body puts a Shape Optimization study's optimized shape in the design as a mesh body, at the threshold the RESULTS panel shows. It is one undo step and one step in the timeline (a mesh step, as Insert Mesh makes). The body is named "<study> shape" and is in the browser's Meshes folder.

A mesh body is triangles, not a solid: right-click it and choose Convert Mesh… to make a solid of it, then model the part again over it and study that. Export Shape… saves the same shape as an STL file instead.

It is greyed until a Shape Optimization study is solved.

## How to use it
1. Solve a Shape Optimization study.
1. Set the **Threshold** in the RESULTS panel until the shape keeps what you want.
1. Click **Promote to Mesh Body** (in the REPORT menu, or the button in the RESULTS panel).

## Where it is
{{ui:SIMULATION › RESULTS › REPORT}}

{{show:sim.promoteMesh}}
