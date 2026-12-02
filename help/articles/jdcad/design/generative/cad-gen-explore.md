---
program: jdcad
area: GENERATIVE DESIGN
kind: command
commands: [gen.explore]
keywords: [outcomes, gallery, scatter plot, compare, iteration, failed, target not reached, yields, target mass, mesh size]
related: [cad-guide-generative-design]
order: 170
---
# Explore

Explore shows the study's outcomes in one window.

## How to use it
1. Click **Explore** (EXPLORE tab, or double-click an outcome in the browser).
2. The gallery shows each outcome's picture with its mass, safety factor (SF), stress, displacement and solve time. **Show** filters by method and material; **Sort by** orders them.
3. Pick **Scatter plot** in **View** and choose what goes **Across** and **Up** (mass against safety factor, for example). Click a point to pick its outcome.
4. Click an outcome to turn it in the view below and to read its numbers. Drag the **Iteration** slider to see its shape at each step of its run.
5. Ctrl+click a second outcome to see the two side by side, turned together.
6. **Show in Canvas** puts the picked outcome (at the step shown) in the canvas; **Export Outcome…** brings it into the design.

## What the numbers mean
- Each outcome's shape is studied again by static stress in every load case, holding only what the study holds: its supports.
- **Failed**: the outcome cannot carry the loads as made, and the gallery says why (for example "The outcome comes apart: Load pad is not joined to the supports"). It has no safety factor. Generate again with a higher safety factor or a finer resolution. Its browser row is marked red.
- **Yields**: the safety factor is under 1, so the largest stress is over the material's yield and the part bends for good under the loads. The row says which load case and how far it moves; the gallery adds "(yields)" after the SF and the browser row is marked red. Do not make it as is: raise the safety factor (Minimize Mass) or the mass target (Maximize Stiffness), or use a finer resolution.
- **Target mass ... missed**: with Maximize Stiffness the shape came out more than 10% over or under the mass asked (the shape cut from the optimizer's field kept more or less than the target). The gallery adds "(off target)" after the mass and the browser row gets a warning mark. More steps or a finer resolution settle the field.
- **Target SF ... not reached**: with Minimize Mass the search looks for the least mass within 2% of the safety factor asked. When it cannot get there it says why: a little lighter the shape comes apart or drops below the target in a step, the preserve geometry alone is already that strong, or even the whole design space is not strong enough. It also says when the safety factor on the finer mesh is more than 5% off the coarser one's: the most stress is not settled at that mesh.
- **Checked on**: the element size of that static stress study. The check meshes the outcome as SIMULATION meshes the exported Solid Body (every face flat, the support and the load only on the faces that lie on the preserve faces). The outcome is checked on a finer mesh than the search used, and the coarser mesh's safety factor is shown beside it. To get the same numbers in SIMULATION on the exported shape, pick **Custom** as the **Element Size** in **Mesh Settings** and type that size. Where the two differ a lot, the most stress sits at a sharp inside corner and keeps rising with a finer mesh: round that corner in the part you make.
- Displacements show four significant digits (0.0035", not 0.004").

## Where it is
{{ui:GENERATIVE DESIGN › EXPLORE › EXPLORE}}

{{show:gen.explore}}
