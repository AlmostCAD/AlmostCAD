---
program: jductcam
area: Takeoff
kind: command
commands: []
keywords: [piece number, location, zone, liner, special instruction, label text, floor, system, see me before forming, bought out, scope, drawing, change order, user 1, user 2, co view]
related: [cam-piece-label, cam-property-grid, cam-output-files]
order: 30
summary: The Piece #, Location / Zone, Liner, Special instr., Bought out and scope boxes.
---
# Job details for the label

The **JOB METADATA** section holds text that does not change the cut. It is printed on the piece labels so the crew knows what the piece is and where it goes.

## The boxes

| Box | What it does |
| --- | --- |
| Piece # | The shop's piece number. A duplicate of an item gets the number raised by one. |
| Location / Zone | Where the piece goes: a floor, system or zone. |
| Liner | No Liner, 1/2" Liner, 1" Liner, 1-1/2" Liner or 2" Liner. |
| Special instr. | A line of instruction in capitals on the label. The box shows "e.g. SEE ME BEFORE FORMING". |
| Bought out | A check box: "not cut - on the bought-out list". A bought-out item is left out of the nest and the cut programs. It goes on the BOUGHT OUT report. |

## Scope

The **SCOPE** section tags an item so you can sort a big job: **Drawing**, **Floor**, **System**, **Change order**, **User 1** and **User 2**. They show in the job table as columns (DWG, LOC, CO). They do not change the cut.

Above the job table, the scope bar has **SHOW** to filter, **SORT**, **CO VIEW** to look at one change order, **SHOW ALL**, and **SET** to put one value on every ticked row. The CHANGE ORDERS report in Job Files lists the change-order tags. See [The Job Files screen](help:cam-job-files-screen).

## Steps

1. Select the item.
2. Fill in the boxes.
3. Click the **LABEL** tool on the Nest tab and click a part to see what the label will carry. See [Piece labels](help:cam-piece-label).

## Tips

- Only Bought out changes what is cut: it takes the item out. The other boxes never change the flat pattern or the G-code.
- The liner shows in its own box on the printed label.
- A job from AlmostTakeoff may arrive with these boxes filled in. See [Jobs from AlmostTakeoff and TAKEOFF](help:cam-job-from-takeoff).
