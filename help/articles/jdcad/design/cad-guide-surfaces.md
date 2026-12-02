---
program: jdcad
area: DESIGN
kind: guide
commands: [surf.extrude, surf.revolve, surf.sweep, surf.loft, surf.patch, surf.ruled, surf.offset, surf.boundaryFill, surf.trim, surf.untrim, surf.extend, surf.stitch, surf.unstitch, surf.reverseNormal, surf.deleteFace, surf.flat, an.zebra, an.curvature, an.comb, an.draft, an.iso, an.minRadius]
keywords: [surface, surface modeling, surface body, open shell, stitch, patch, trim, flat development, transition, zebra, curvature]
related: [cad-surf-extrude, cad-surf-patch, cad-surf-trim, cad-surf-stitch, cad-surf-flat, cad-thicken, cad-an-zebra, cad-guide-solids]
order: 6
---
# Surface modeling

A surface body is a skin with no thickness: an open shell of faces. Surfaces shape what is hard to make as a solid (a blend, a cover, a hood), then become a solid by stitching, thickening or filling. This guide covers the **SURFACE** tab, right after SOLID in DESIGN.

## What a surface body is
- It is listed under **Bodies** with the surface icon, beside the solids.
- Its two sides are drawn in two colors: the front in the body color, the back in a warm tan. [Reverse Normal](cmd:surf.reverseNormal) turns it over.
- [Measure](cmd:measure) and **Properties** give its area. A surface has no volume and no weight.
- Solid steps (an extrude that cuts or joins) leave surfaces alone. A surface can be the tool for [Split Body](cmd:splitbody) and [Split Face](cmd:splitface) (a face of it cuts with the whole surface), and the target of [Replace Face](cmd:replaceface).
- It saves with the design and goes into STEP files as a shell.

## Making surfaces
- [Extrude](cmd:surf.extrude), [Revolve](cmd:surf.revolve), [Sweep](cmd:surf.sweep) and [Loft](cmd:surf.loft) work like the SOLID ones but take open sketch curves and edges too, and make no ends. With **Chain Curves** on, one click picks a whole chain of joined curves.
- [Patch](cmd:surf.patch) fills a closed loop of edges or curves, Connected, Tangent or Curvature to the faces round it.
- [Ruled](cmd:surf.ruled) grows a strip off edges; [Offset](cmd:surf.offset) copies faces out along their normals.

## Shaping them
- [Trim](cmd:surf.trim) cuts surfaces with a tool and takes off the pieces you click; [Untrim](cmd:surf.untrim) gives a face its surface back.
- [Extend](cmd:surf.extend) carries open edges on: Natural, Tangent or Perpendicular.
- [Delete Face](cmd:surf.deleteFace) takes faces off a body, healed or left open.

## Back to a solid
- [Stitch](cmd:surf.stitch) sews surfaces that meet; closed all round, they become a solid.
- [Boundary Fill](cmd:surf.boundaryFill) makes the closed cells between surfaces, bodies and planes a solid.
- [Thicken](cmd:thicken) grows a surface into a wall of a thickness.
- [Unstitch](cmd:surf.unstitch) goes the other way: a body's faces as surfaces.

## Duct and sheet metal pieces
1. Model the piece as a surface: the inside or outside of the metal.
2. [Flat Development](cmd:surf.flat) rolls a surface of flat, cylindrical and conical faces out flat, exactly, beside the model. Right-click the flat piece and pick **Export DXF…** for the plasma table: the outline on layer CUT, the lines where faces met on layer BEND. Freeform faces (a lofted square to round), spheres and tori cannot be laid flat exactly and are refused.
3. For a part with a gauge and bends, [Thicken](cmd:thicken) the surface and use [Convert to Sheet Metal](cmd:sm.convert): the flat pattern then counts the bend allowance from the sheet metal rule's K factor.

## Checking smoothness (INSPECT)
[Zebra](cmd:an.zebra), [Curvature Map](cmd:an.curvature), [Curvature Comb](cmd:an.comb), [Draft Analysis](cmd:an.draft), [Isocurve Analysis](cmd:an.iso) and [Minimum Radius](cmd:an.minRadius) are drawn over the model and kept in the browser's **Analysis** folder. Click the eye to hide one, double-click it to change it, right-click it to delete it. They are in the SOLID tab's INSPECT menu too.

## With the AI
The AI makes every surface step with the same options as the dialogs, and adds, shows, hides and deletes the analyses.
