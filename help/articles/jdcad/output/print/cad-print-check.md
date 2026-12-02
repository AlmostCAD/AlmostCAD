---
program: jdcad
area: PRINT
kind: command
commands: [print.check]
keywords: [printability, thin walls, overhangs, too big, closed mesh]
related: [cad-guide-printing, cad-print-slice, cad-print-settings]
order: 60
---
# Check

Check looks at the plate shown and lists what stands in the way in the PRINT panel's CHECKS: a part that is not a closed mesh (the slicer cannot tell its inside from its outside), a part off the bed or bigger than the build volume, parts overlapping, overhangs with supports off, and once sliced, walls thinner than the nozzle can print and supports that could not reach the bed.

## How to use it
1. Click **Check**. A message says how many things to look at.
2. Click a check to light its part. A part bigger than the bed gets a **Split for Bed** button.

## When it refuses
- Slice refuses while a check is an Error.

## Where it is
{{ui:PRINT › SETUP › CHECK}}

{{show:print.check}}
