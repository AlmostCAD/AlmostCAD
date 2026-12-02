---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.mesh]
keywords: [mesh size, element size, refine, local refine, curvature, mesh]
related: [cad-guide-sim-vibration-heat-buckling, cad-sim-solve]
order: 40
---
# Mesh Settings

Mesh Settings sets how finely solid bodies are cut into elements for the solve. Smaller elements follow the shape and the stress closer, and take longer.

## How to use it
1. Click **Mesh Settings**.
2. **Element Size**: **Automatic (from the part's size)**, or **Custom** and type the **Size**.
3. **Curvature Refine** (on at first): curved faces such as holes and rounds get smaller elements.
4. **Local Refine** (optional): click faces to mesh finer there, and type their **Local Size**.
5. Click **OK**.

The elements' outside corners and edge middles are pulled onto the part's surface, round faces too, so the numbers settle as the size gets smaller (a 1" round bar 12" long, fixed at one end, comes within 2% of the hand check at every size). Where a Fixed face meets the sides, the stress keeps rising with a smaller size: the support holds that edge rigid. Read the stress a little away from it.

The automatic size is a twentieth of the model's largest span or a third of its thinnest, whichever is less. A finer size anywhere goes no finer than a quarter of the element size. The browser's **Mesh** row says the size; the RESULTS panel says how many elements and nodes the solve used and how closely the mesh filled the bodies.

## Where it is
{{ui:SIMULATION › SETUP › MESH}}

{{show:sim.mesh}}
