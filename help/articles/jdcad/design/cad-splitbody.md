---
program: jdcad
area: DESIGN
kind: command
commands: [splitbody]
keywords: [split body, cut in two, cut body, divide body, slice, separate pieces]
related: [cad-splitface, cad-combine, cad-guide-edges-threads]
order: 51
---
# Split Body

Split Body cuts bodies in pieces with a plane, a face or sketch curves. Every piece is kept as a body of its own.

## How to use it
1. Click **Split Body** (open the menu under **MODIFY**).
2. Click the bodies in **Body to Split**.
3. Click the **Splitting Tool** box, then a plane, a face, or sketch curves.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Body to Split | The bodies to cut. |
| Splitting Tool | One plane or face, or sketch curves (lines, arcs and circles, pushed square to their sketch, both ways). Picking a plane or face after curves replaces them. |
| Extend Splitting Tool | Carries a face on past its edges (a flat face as its whole plane, a round one as its whole round) and a sketch line past its ends. On at the start. |

## Good to know
- The first piece keeps the body's name; the others are new bodies in the browser.
- A body the tool does not cut in two stays whole and the step says so. "The splitting tool does not cut the body in two" when none is cut.

## Where it is
{{ui:DESIGN › SOLID › MODIFY}}

{{show:splitbody}}
