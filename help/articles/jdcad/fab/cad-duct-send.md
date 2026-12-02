---
program: jdcad
area: DESIGN
kind: command
commands: [duct.send]
keywords: [send duct job, generate, nest, cut programs, g-code, job file, plasma program]
related: [cad-guide-duct-fittings, cad-duct-list, cad-duct-startjd, cad-duct-flats]
order: 110
---
# Send to AlmostCAM

Send to AlmostCAM opens the duct job so you can preview the nest, have AlmostCAM write the cut programs, or save the job file.

## How to use it
1. Model your fittings with the commands on the **RECT** and **ROUND** groups, or [AlmostCAM Fitting](cmd:duct.jductcam).
2. Click **Send to AlmostCAM**. It opens the same **DUCT FITTINGS** window as [Duct Fittings](cmd:duct.list).
3. Check the **Job #** and the table.
4. Make sure AlmostCAM is running (click **Start AlmostCAM** in the window if not).
5. Click **Preview Nest** to see the sheets, or **Generate in AlmostCAM** to have AlmostCAM write the job, or **Save Job File…** to keep a job file (.json).

After **Generate in AlmostCAM** a message says how many files AlmostCAM wrote and where, and the folder opens.

## If AlmostCAM isn't running
- **Preview Nest** and **Generate in AlmostCAM** stop with "Start AlmostCAM first".
- **Save Job File…** still works, because it only writes the job.
- Nothing you modeled is lost.

## Tips
- AlmostCAM does all the cutting numbers: seams, connector allowances, notches, nesting and G-code. AlmostCAD sends sizes, connectors, seam, gauge, material and quantity.
- **Generate in AlmostCAM** needs an AlmostCAM license. Without one the nest still shows and the cut programs are withheld.
- This command isn't in the web version.
- [Duct fittings in DESIGN](help:cad-guide-duct-fittings) walks the whole job.

## Where it is
{{ui:DESIGN › DUCT › ALMOSTCAM}}

{{show:duct.send}}
