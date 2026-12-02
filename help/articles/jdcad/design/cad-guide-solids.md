---
program: jdcad
area: DESIGN
kind: guide
commands: [extrude, revolve, sweep, fillet, chamfer, shell, combine, mirror, pattern.rect, pattern.circ, hole]
keywords: [3d, solid modeling, make a part, features, pad, boss, cut, pocket, round edges, hollow, array, copy, bolt holes, model a part]
related: [cad-extrude, cad-revolve, cad-sweep, cad-fillet, cad-chamfer, cad-shell, cad-combine, cad-mirror, cad-pattern-rect, cad-pattern-circ, cad-hole, cad-guide-sketching]
order: 6
---
# Making solids

Solids are the parts you build from sketches. This guide is a map of the tools in {{ui:DESIGN › SOLID › CREATE}} and {{ui:DESIGN › SOLID › MODIFY}}, and when to use each.

## The basic job
1. Make a sketch of the shape. See [Sketching](help:cad-guide-sketching).
2. Finish the sketch.
3. Use a solid tool on the closed shape: [Extrude](cmd:extrude) is the usual one.
4. Add features: holes, fillets, shells, patterns.
5. Each step is in the timeline, so you can go back and change it. See [the timeline](help:cad-guide-timeline).

## Turn a sketch into a solid
| Tool | Use it for |
| --- | --- |
| [Extrude](cmd:extrude) | Plates, bars, pockets and anything with a constant cross-section. |
| [Revolve](cmd:revolve) | Round parts: shafts, rings, cones. |
| [Sweep](cmd:sweep) | A shape along a path, like a rail or a bent bar. |
| [Loft](cmd:loft) | A transition between two or more shapes. |
| [Box](cmd:box), [Cylinder](cmd:cylinder) | A quick block or round bar with no sketch. |
| [Coil](cmd:coil) | Springs, screw threads, helical slots. |

Most of these have an **Operation**: **Join** adds to a body, **Cut** removes, **Intersect** keeps the overlap, **New Body** starts a new one and **New Component** puts the new body in a component of its own. With no bodies yet the Operation starts at New Body. Once a body exists it starts at Join.

## Change a solid
| Tool | Use it for |
| --- | --- |
| [Press Pull](cmd:presspull) ({{key:Q}}) | Moving a face in or out. On an edge it rounds it. |
| [Fillet](cmd:fillet) ({{key:F}}) | Rounding edges. |
| [Chamfer](cmd:chamfer) | Angling edges. |
| [Shell](cmd:shell) | Hollowing out a part. |
| [Combine](cmd:combine) | Joining, cutting or overlapping two bodies. |

## Repeat and mirror
| Tool | Use it for |
| --- | --- |
| [Rectangular Pattern](cmd:pattern.rect) | Copies in a row or a grid. |
| [Circular Pattern](cmd:pattern.circ) | Copies around an axis. |
| [Mirror](cmd:mirror) | A mirror-image copy across a plane. |

## Make holes
1. Make a sketch on the face and place a [Point](cmd:sk.point) where each hole goes.
2. Dimension the points from an edge. See [Sketch Dimension](cmd:sk.dim).
3. Finish the sketch and click [Hole](cmd:hole) ({{key:H}}).
4. Click the points, then pick **Simple**, **Counterbore** or **Countersink**, and set the sizes.

## Work with dialogs
All the solid tools use the same kind of dialog:
1. Pick what to work on. You can pick it before you open the tool, and it is used right away.
2. Type values, or drag the arrow in the canvas. The preview updates as you go.
3. Click **OK**, or press {{key:Enter}} from a value box. **Cancel**, the close button on the title bar and {{key:Esc}} all back out.
4. Press {{key:Delete}} inside a command to remove the last thing you picked.
5. Press {{key:Space}} or {{key:Enter}} afterward to repeat the last command.

Value boxes take fractions and formulas. The up and down arrows step by 1/16 in, or by 1 in with {{key:Shift}}. Each value becomes a parameter. See [Parameters and expressions](help:cad-guide-parameters).

> Tip: Fillet last. Rounded edges make later changes harder, because the fillet depends on the edges it was made on.
