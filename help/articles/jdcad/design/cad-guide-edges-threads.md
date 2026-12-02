---
program: jdcad
area: DESIGN
kind: guide
commands: [fillet, chamfer, thread, hole, draft, scale, offsetface, replaceface, splitface, splitbody]
keywords: [edges, threads, face edits, weld prep, bevel, tapped hole, cosmetic thread, split, draft, scale, offset face, replace face, rule fillet, asymmetric fillet]
related: [cad-fillet, cad-chamfer, cad-thread, cad-hole, cad-draft, cad-scale, cad-offsetface, cad-replaceface, cad-splitface, cad-splitbody, cad-guide-solids]
order: 7
---
# Edges, threads and face edits

These tools finish a part once its shape is there: they round and bevel its edges, thread its rods and holes, and change its faces and bodies. Each one is a step on the timeline you can edit (double-click it), suppress or undo, and every size is a parameter.

## Edges
| You want | Use |
| --- | --- |
| A round, one radius | [Fillet](cmd:fillet), Radius Type **Constant**. |
| A round that reaches further onto one face | [Fillet](cmd:fillet), Radius Type **Asymmetric**. |
| Every edge of a face or a part rounded, or only its inside or outside corners | [Fillet](cmd:fillet), Type **Rule Fillet**. |
| A 45° break | [Chamfer](cmd:chamfer), **Equal Distance**. |
| A bevel with two different legs | [Chamfer](cmd:chamfer), **Two Distances**. |
| A weld prep (37.5° down a plate edge or across a tube end, with or without a land) | [Chamfer](cmd:chamfer), **Distance and Angle**: the distance goes on the narrower face (the edge face, the tube's end), as the arrow shows. |

## Threads
- [Thread](cmd:thread) puts a unified inch, metric or pipe thread on a rod or in a hole you already have.
- [Hole](cmd:hole) with **Tap Type** **Tapped** drills the tap drill and threads it in one step; **Taper Tapped** makes a pipe tap.
- Cosmetic threads (Modeled off) are quick: the face keeps its size and shows bands one pitch apart. Modeled threads are cut in.
- Each thread keeps its note, like "1/4-20 UNC-2B", for drawings.
- The sizes and tap drills come from the parts library's thread tables.

## Faces and bodies
| You want | Use |
| --- | --- |
| Side faces tilted so a part pulls out of a die | [Draft](cmd:draft) |
| A part bigger or smaller (or stretched one way) | [Scale](cmd:scale) |
| Faces moved in or out, round ones too | [Offset Face](cmd:offsetface) |
| A face brought to a plane or another part's face | [Replace Face](cmd:replaceface) |
| One face in two pieces | [Split Face](cmd:splitface) |
| One body in two pieces | [Split Body](cmd:splitbody) |

## Where they are
Thread is in {{ui:DESIGN › SOLID › CREATE}}, after Hole. Draft and Scale are in {{ui:DESIGN › SOLID › MODIFY}} after Shell; Offset Face, Replace Face, Split Face and Split Body come after Combine.
