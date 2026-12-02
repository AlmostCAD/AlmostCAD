---
program: jdcad
area: DESIGN
kind: command
commands: [mesh.remesh]
keywords: [even triangles, retriangulate, uniform, adaptive, edge length]
related: [cad-guide-mesh-tools, cad-mesh-convert, cad-insert-mesh]
order: 202
---
# Remesh

Remesh makes a mesh body's triangles even: long edges are split, short ones joined, edges turned toward six triangles at each corner, and the corners slid along the surface. Sharp edges, the edges of holes and the edges between face groups stay where they are.

## How to use it
1. Click **Remesh**.
2. Pick the mesh bodies.
3. Set **Edge Length** and click **OK**. The message says how many triangles there were and are.

## Options
- **Type**: **Uniform** (every edge about Edge Length, the first choice) or **Adaptive** (down to a quarter of it where the surface turns).
- **Edge Length**: the length of the triangles' edges. The first value is 0.1 in.
- **Passes**: how many times the triangles are split, joined, turned and evened out. The first value is 4.
- **Keep Open Edges**, **Keep Face Group Edges**, **Keep Sharp Edges** (edges where the faces turn more than 40 deg): on at first.
- **Preview**: shows the result while the dialog is open. Off at first for a mesh of more than 200,000 triangles.

## When it refuses
- An Edge Length that would make more than about two million triangles is refused: make the edge longer.
- Only mesh bodies go in.

## Tips
- Remesh a scan before Smooth or Reduce for an even result.

## Where it is
{{ui:DESIGN › MESH › PREPARE}}

{{show:mesh.remesh}}
