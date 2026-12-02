---
program: jductcam
area: Takeoff
kind: command
commands: []
keywords: [lock, seam, pittsburgh, large pittsburgh, button punch, snaplock, butt weld, two l, one-piece wrap, construction, pressure class, wg]
related: [cam-seams, cam-property-grid, cam-flat-patterns]
order: 29
summary: Pick the seam (lock), the way the duct is built, and the pressure class.
---
# Lock, construction and pressure

The **SEAM & CONSTRUCTION** section has these lists: **Lock**, **Construction**, **Cut on**, **Pressure class**, **Spec** and **Job spec**. The last two are covered in [Specs and Auto](help:cam-specs).

## Lock

The longitudinal seam that closes the corners. The list starts with **Auto (spec)**, then:

- Pittsburgh
- Large Pittsburgh
- Button punch snaplock
- Butt weld
- Grooved
- Lap weld
- 1/2" Lap (square-to-round only)

Shops can add locks of their own in Shop Standards.

The lock sets the pocket and tab allowances on the blank edges. See [Seams and locks](help:cam-seams). The same list is on the preview as SEAM.

## Construction

How the duct is built from flat pieces:

| Choice | Result |
| --- | --- |
| Two L pieces | Two identical L-shaped pieces, one bend each. Each piece carries the pocket on one end and the tab on the other. |
| One-piece wrap | One blank with three bends. The seam closes the fourth corner. |
| 4 panels (tab + pocket) | Four flat panels, each with a tab on one edge and a pocket on the other. |
| Pinwheel (4 broke panels) | Four broke panels that lock around in a pinwheel. |
| Auto (spec) | The specification picks one. |

With both ends TDF or TDC, a stored Two L pieces cuts as a Pinwheel. Pick One-piece wrap or another choice yourself to override that.

A Transition has its own **Wrap construction** list. See [Transition and offset](help:cam-fitting-transition-offset).

## Cut on

On a straight duct, **Table (nest + cut)** nests the piece on the plasma table. **Coil line (shear to length)** sends it to the coil line list instead. See [Output files](help:cam-output-files).

## Questions the program asks

The engine does not change the construction behind your back. It asks.

- A Two L piece too long for the table raises an amber question with **CUT AS 4 PANELS**, **KEEP AS IS** and **WHY…**. Until you answer, that item is not cut.
- A face too wide for the coil asks where the standing seam goes: **CENTERED**, **FULL SHEET + FILLER**, **AT…**, **KEEP AS IS** or **WHY…**.

## Pressure class

Pick 1/2", 1", 2", 3", 4", 6" or 10" wg, or a negative class such as -1/2" wg. The pressure class goes on the piece label. When Lock, Gauge or Construction are on Auto (spec), the pressure class also picks the spec, and that can change the gauge and the cut. With everything set by hand it changes nothing but the label.

## Steps

1. Select the item.
2. Pick the **Lock**.
3. Pick the **Construction**.
4. Pick the **Pressure class**.
5. Check the flat patterns and the COMPUTED box.

## Tips

- Two L pieces is the default on a new item.
- A One-piece wrap is wider, so check the COMPUTED box for OVER COIL on big ducts.
- The Shop Standards numbers for the snaplock are flagged VERIFY until your shop measures them.
