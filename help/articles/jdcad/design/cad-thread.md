---
program: jdcad
area: DESIGN
kind: command
commands: [thread]
keywords: [thread, threads, tap, threaded rod, bolt thread, UNC, UNF, metric thread, M thread, NPT, pipe thread, cosmetic thread, modeled thread, left hand thread, thread note, thread class, 2A, 2B, 6g, 6H]
related: [cad-hole, cad-coil, cad-guide-edges-threads]
order: 23
---
# Thread

Thread puts a thread on a round face: the outside of a rod or the wall of a hole. A cosmetic thread keeps the face its size and shows the thread on it; a modeled thread is cut into the part.

## How to use it
1. Click **Thread** (open the menu under **CREATE**).
2. Click the round faces in the **Faces** box. Click near the end the thread starts from.
3. The **Size** and **Designation** start at the thread that fits the first face. Change them if you need another.
4. Tick **Modeled** to cut the thread in, or leave it off.
5. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Faces | The round faces to thread. |
| Modeled | Cuts the thread into the face. Off (the start), the face keeps its size and the thread is drawn on it. |
| Full Length | The thread runs the whole face. On at the start. |
| Thread Length | How long the thread is, when Full Length is off. Starts at 1/2 in. |
| Offset | How far from the end the thread starts, when Full Length is off. Starts at 0. |
| Thread Type | **Unified Inch (UNC / UNF)**, **Metric (M Profile)** or **Pipe (NPT)**. |
| Size | The nominal size: 1/4, #10, M6, or 1/2" for a pipe thread. |
| Designation | The thread of that size: 1/4-20 UNC or 1/4-28 UNF, M10x1.5 or M10x1.25, 1/2-14 NPT. |
| Class | Outside threads: 1A, 2A, 3A (inch) or 6g, 4g6g, 6e (metric). Holes: 1B, 2B, 3B or 6H, 5H, 4H5H, 6G. Pipe threads have none. Starts at 2A / 2B or 6g / 6H. |
| Rotation | **Right Hand** or **Left Hand**. |

## What you see
- A cosmetic thread shows bands one pitch apart on the face, as long as the thread runs.
- The thread keeps its note for drawings, like "1/2-13 UNC-2A", "M6x1-6H" or "1/2-14 NPT", with " LH" for a left-hand thread.
- A modeled thread is a 60° groove cut along a helix (pipe threads on a cone, 1 in 16 on the diameter). Where the thread reaches a free end of the face it runs out past it, so the groove goes right off the end.
- While the dialog is open, a modeled thread's preview shows the groove it will cut; the cut itself is made when you click **OK**.

## On a drawing
A drawing shows a thread the simplified way, cosmetic or modeled: from the side, two dashed thread lines (an outside thread at its minor diameter, a hole at its major diameter) as long as the thread runs; end on, a dashed circle. The thread's note ("1/2-13 UNC-2A"; a tapped hole that does not go through also gives its thread depth, "1/2-13 UNC-2B ▽3/4") is written once on the sheet, with a leader to the thread lines. A modeled thread is drawn from the plain round face, never from its helix, so the drawing comes up quickly.

## When it can't be made
- "A thread goes on a round face (a rod or a hole)": pick a round face.
- "The thread (1.500") runs past the face (1.000" long)": make the length or the offset smaller.
- "The thread could not be cut into the body": the geometry engine could not cut this modeled thread cleanly. The body is left as it was: make the thread cosmetic, or change its length.
- A face far from the thread's size is built, with a note on the step: "The face is 0.500" across; a 1-8 UNC thread wants about 1.000"".

## Tips
- For a tapped hole, the [Hole](cmd:hole) command drills the tap drill and threads it in one step.
- Modeled threads are slow to work out on long threads; cosmetic is the usual choice.

## Where it is
{{ui:DESIGN › SOLID › CREATE}}

{{show:thread}}
