---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.jductcam]
keywords: [send to cam, send to jductcam, make job, cut list, send fittings, patterns, nest, to the plasma, export job]
related: [cad-guide-takeoff-send, cad-takeoff-all, tk-guide-send, cam-getting-started]
order: 100
---
# Send to AlmostCAM

Sends the fittings of what is built, as you edited them, to AlmostCAM as a job.

## How to use it
1. Click **Build All** first. Only what is built is sent.
2. Click **Send to AlmostCAM**.
3. AlmostCAM starts if it is not running, reads the job, and comes to the front with the job open.
4. A message says how it went, for example: Sent to AlmostCAM as job "Sample Set M-101": 38 of 40 pieces read, 2 to look at there.
5. In AlmostCAM, look at the pieces it marks, then generate the job.

## What goes
- The duct fittings of everything built, with your edits. Deleted pieces are not sent.
- Offsets go with their rise.
- Each item carries its tags: drawing, floor, system, change order and two of your own. Set them in the SCOPE section of [PROPERTIES](help:cad-guide-takeoff-properties).
- Diffusers, grilles and VAV boxes go along as purchased items that are not cut.

## If AlmostCAM does not take it
A message says "AlmostCAM did not take it" and why. A Save window opens so you can keep the job as an AlmostCAM job file (.json). Open it later in AlmostCAM with {{ui:FILE › IMPORT}}.

## Tips
- If you see "Nothing built yet: build the takeoff first (BUILD > Build All)", build it first.
- "Nothing to cut: no duct built" means only boxes or devices are built.
- The web version of AlmostCAD has no AlmostCAM.

## Where it is
{{ui:TAKEOFF › BUILD › SEND}}

{{show:takeoff.jductcam}}
