---
program: jdcad
area: DRAWING
kind: command
commands: [dw.weld]
keywords: [weld symbol, welding symbol, fillet weld, groove weld, bevel, v groove, plug weld, spot weld, seam weld, all around, field weld, arrow side, other side, intermittent, pitch, tail]
related: [cad-guide-shop-symbols]
order: 169
---
# Weld Symbol

Weld Symbol places a weld symbol on its reference line, with the arrow to the joint: the weld on the arrow side, the other side or both, its size, length and pitch, and the marks the welder needs.

## How to use it
1. Click **Weld Symbol** in the SYMBOLS group.
2. Click the joint the arrow points at, then where the reference line goes. The line runs away from the joint (right or left).
3. Fill in the ARROW SIDE and, for welds on the far side, open OTHER SIDE.
4. Click **OK**.

## Each side
| Option | What it does |
| --- | --- |
| Weld | None, Fillet, Square Groove, V-Groove, Bevel Groove, U-Groove, J-Groove, Flare-V Groove, Flare-Bevel Groove, Plug or Slot, Spot or Projection, Seam, Back or Backing, Surfacing. |
| Size | Left of the symbol (1/4). |
| Effective Throat | Groove welds: in parentheses after the size. |
| Length, Pitch | Right of the symbol as length-pitch (2-6) for an intermittent weld. A pitch needs a length. |
| Groove Angle | Beyond the symbol (60°). |
| Root Opening | Inside the groove symbol. |
| Number of Welds | Plug and spot welds: in parentheses beyond the symbol. |
| Contour, Finish | Flush, Convex or Concave beyond the symbol, and its finish letter C, G, H, M, R or U. A finish needs a contour. |
| No Side (on the line) | Spot and seam welds with no side: the symbol sits on the line. |

The arrow side's weld hangs under the reference line, the other side's over it.

## The whole symbol
| Option | What it does |
| --- | --- |
| Weld All Around | A circle where the arrow meets the reference line. |
| Field Weld | A flag at that point, pointing to the tail. |
| Staggered | With welds on both sides: the other side's symbol set off along the line. |
| Tail Note | The process, spec or detail at the tail (GMAW). |
| Closed Tail | A box round the tail note (a reference). |
| Reference Line | **Right** or **Left** of the joint. It is set by where you click, until you pick it. |

## Good to know
- Double-click a weld symbol to change it; drag it to move it. The arrow stays on its joint and follows the part.
- The DXF puts weld symbols on the WELDS layer.

## Where it is
{{ui:DRAWING › DRAWING › SYMBOLS}}

{{show:dw.weld}}
