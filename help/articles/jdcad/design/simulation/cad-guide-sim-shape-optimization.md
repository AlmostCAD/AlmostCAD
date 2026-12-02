---
program: jdcad
area: SIMULATION
kind: guide
commands: [sim.newStudy, sim.preserve, sim.obstacle, sim.symmetry, sim.settings, sim.solve, sim.result.density, sim.promote, sim.promoteMesh]
keywords: [shape optimization, topology optimization, lightweight, generative, remove material, simp]
related: [cad-sim-preserve, cad-sim-obstacle, cad-sim-symmetry, cad-sim-promote, cad-sim-promote-mesh, cad-sim-settings, cad-guide-sim-vibration-heat-buckling]
order: 3
---
# Shape optimization

Shape Optimization finds the stiffest shape for a part's loads that keeps a share of its mass. Use it to see where material does work and where it can come out, then model the part again from it.

## Set it up
1. Model the design space: a solid body as big as the part may be.
2. Click [New Study](cmd:sim.newStudy), pick **Shape Optimization**, and click **OK**.
3. Add [Supports](cmd:sim.support) and loads ([Force](cmd:sim.force), [Pressure](cmd:sim.pressure)) as in a stress study. The faces they are on are always kept.
4. Keep material where it must stay with [Preserve Region](cmd:sim.preserve): around bolt holes and mounting faces, or whole bodies.
5. Keep space empty with [Obstacle Region](cmd:sim.obstacle): draw a body where nothing may go and pick it.
6. Add a [Symmetry Plane](cmd:sim.symmetry) if the part should be the same on both sides.
7. In [Study Settings](cmd:sim.settings) set the **Target mass (%)** (40 at first) and the most **Steps**.
8. A finer [mesh](cmd:sim.mesh) gives a finer shape and takes longer.

## Solve and use the result
1. Click [Solve](cmd:sim.solve). Each step solves the part and moves material to where it works hardest; the progress window counts the steps.
2. RESULTS shows the [Shape](cmd:sim.result.density): the smoothed shape over the faint design space. The panel gives the mass kept, how much stiffer it is than the design space at the same mass, and the steps it took.
3. Move the **Threshold** to keep more (lower) or less (higher) material in the shape shown.
4. [Promote to Mesh Body](cmd:sim.promoteMesh) puts it in the design as a mesh body (Convert Mesh makes it a solid), or [Export Shape…](cmd:sim.promote) saves it as an STL mesh.
5. Model the part again from it, then run a Static Stress study on the new part to check it.

## Good to know
- The result is a guide, not a finished part: its surfaces follow the mesh, smoothed.
- It looks for stiffness at the target mass, not for a safety factor: check the redesigned part's stress.
- Loads on one spot make the shape gather there; spread them over the faces they really act on.
