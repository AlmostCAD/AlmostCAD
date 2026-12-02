---
program: jdcad
area: DESIGN
kind: command
commands: [duct.startJd]
keywords: [launch almostcam, open almostcam, almostcam not running, start cam, ductcam server]
related: [cad-guide-duct-fittings, cad-duct-send, cad-duct-flats, cad-duct-jductcam]
order: 120
---
# Start AlmostCAM

Start AlmostCAM starts AlmostCAM on this PC, with no browser window, so AlmostCAD can ask it for flat patterns and send it jobs.

## How to use it
1. Click **Start AlmostCAM**.
2. Wait a moment. A message says "AlmostCAM <version> is running". If it was already running you get "AlmostCAM <version> is already running".

## If it won't start
AlmostCAD needs to know where AlmostCAM lives. Open **Preferences** and go to **Duct**:
- **AlmostCAM folder**: the folder that holds ductcam_ui.py. If it is blank, AlmostCAD looks on the Desktop. If it can't find it you get "Set the AlmostCAM folder (the one with ductcam_ui.py) in Preferences > Duct".
- **Port**: normally 8474. Leave it unless AlmostCAM was set to another.
- **Python**: leave blank to use "python".

If AlmostCAM doesn't answer in about 20 seconds you get "AlmostCAM did not answer on port ...".

## Tips
- You don't have to use this command first. The **Start AlmostCAM** button in the Duct Fittings, Flat Patterns and AlmostCAM Fitting windows does the same thing.
- It's also in the Browser: right-click the **Duct Job** row.
- Not in the web version, which has no AlmostCAM.

## Where it is
{{ui:DESIGN › DUCT › ALMOSTCAM}}

{{show:duct.startJd}}
