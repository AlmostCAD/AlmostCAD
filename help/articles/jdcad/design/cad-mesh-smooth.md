---
program: jdcad
area: DESIGN
kind: command
commands: [mesh.smooth]
keywords: [soften, even out, noise, rough scan]
related: [cad-guide-mesh-tools, cad-mesh-convert, cad-insert-mesh]
order: 212
---
# Smooth

Smooth evens out a mesh body's surface without shrinking it (each pass moves the corners in, then a little back out).

## How to use it
1. Click **Smooth**.
2. Pick the mesh bodies.
3. Set **Passes** and **Smoothness**, and click **OK**.

## Options
- **Passes**: the first value is 5.
- **Smoothness**: how far each pass moves a corner toward its neighbors, more than 0 up to 1. The first value is 0.5.
- **Keep Open Edges**: on at first. **Keep Face Group Edges**: off at first.
- **Preview**: shows the result while the dialog is open. Off at first for a mesh of more than 200,000 triangles.

## When it refuses
- Smoothness outside 0 to 1 is refused.

## Tips
- Smooth rounds sharp edges too: turn on Keep Face Group Edges after Generate Face Groups to keep them.

## Where it is
{{ui:DESIGN › MESH › MODIFY}}

{{show:mesh.smooth}}
