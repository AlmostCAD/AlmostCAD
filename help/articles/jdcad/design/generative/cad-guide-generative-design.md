---
program: jdcad
area: GENERATIVE DESIGN
kind: guide
commands: [gen.newStudy, gen.preserve, gen.obstacle, gen.start, gen.symmetry, gen.case, gen.support, gen.force, gen.pressure, gen.moment, gen.gravity, gen.objectives, gen.mfg, gen.materials, gen.settings, gen.generate, gen.explore, gen.export]
keywords: [generative design, topology optimization, lightweight bracket, organic shape, plasma profile, outcomes]
related: [cad-gen-newstudy, cad-gen-preserve, cad-gen-obstacle, cad-gen-mfg, cad-gen-objectives, cad-gen-generate, cad-gen-explore, cad-gen-export, cad-guide-sim-shape-optimization]
order: 1
---
# Generative design

GENERATIVE DESIGN grows parts for you. You model only what the part must have (where it bolts on, where the loads go in) and what it must stay out of; it makes one outcome for each material and each way of making it (printed, milled, or cut from plate on the plasma table), each as light as it can be at the safety factor you ask, and shows them side by side. Everything is solved on this PC.

## Set up the study
1. Model simple bodies for what the part must keep (pads, bosses, rings around bolt holes) and for the space it must stay out of (bolts and their wrenches, ducts, moving parts). For a plate part, model the pads at the plate's thickness.
2. Open **GENERATIVE DESIGN** from the workspace menu and click [New Generative Study](cmd:gen.newStudy).
3. Pick the [Preserve Geometry](cmd:gen.preserve) and the [Obstacle Geometry](cmd:gen.obstacle) (with an offset if it should stay further away). A [Starting Shape](cmd:gen.start) is optional; without one the outcomes grow in the box around the preserve geometry. Add a [Symmetry Plane](cmd:gen.symmetry) if the part should be the same on both sides.
4. In **Load case 1**, add [Structural Constraints](cmd:gen.support) on the preserve geometry's mounting faces and loads on its other faces: [Force](cmd:gen.force) (lb), [Pressure](cmd:gen.pressure) (psi), [Moment](cmd:gen.moment) (in·lb), [Gravity](cmd:gen.gravity).
5. For loads that do not act together, add a [New Load Case](cmd:gen.case) for each, with its own constraints and loads. Every outcome holds under every load case.
6. Set the [Objectives](cmd:gen.objectives): Minimize Mass with a safety factor (2 is a good start), or Maximize Stiffness at a mass; a displacement limit if you need one.
7. Add each way it could be made with [Manufacturing](cmd:gen.mfg), and up to four [Study Materials](cmd:gen.materials). The GENERATE panel counts the outcomes: materials times methods.
8. [Study Settings](cmd:gen.settings): Coarse to try a study out, Medium or Fine for the outcomes you keep.

## Generate
1. Click [Generate](cmd:gen.generate). Two outcomes are solved at a time; the panel shows each run's step and the canvas the shape converging (click a run to watch it).
2. Each outcome ends by being studied again by static stress in every load case. With Minimize Mass, an outcome whose safety factor comes out more than 2% off is given more or less mass and solved again, up to eight more times, and the lightest try that meets it is kept.
3. **Cancel** stops the runs; the outcomes already finished are kept. A run does not resume: save the design after Generate ends.

## Explore and use an outcome
1. On the EXPLORE tab, [Explore](cmd:gen.explore) shows the outcomes: pictures with their mass, safety factor, stress, displacement and solve time, filters and a sort, a scatter plot, the iteration slider, and two side by side.
2. [Export Outcome](cmd:gen.export) brings the one you choose into the design as a solid body, or saves an STL. A 2-axis cutting outcome also exports as a sketch profile extruded to the plate, and as a DXF with true arcs for the plasma table.
3. Check the part you make from it with a Static Stress study in SIMULATION.

## Good to know
- Additive outcomes have no overhang flatter than the overhang angle; milled outcomes have no undercut from the tool directions; a 2-axis outcome is the same profile all through the plate. Explore's numbers say when an outcome could not meet its method everywhere (where preserve or obstacle geometry forces it).
- The outcome's surface follows the solver's elements, smoothed; model the part again over it or use the exported body as it is.
- A coarse resolution can lose thin members: if an outcome comes apart, its numbers say "estimated" and the run gives it more mass.
