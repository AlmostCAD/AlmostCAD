---
program: takeoff
area: SEND
kind: command
commands: [to-jductcam]
keywords: [send to almostcam, to cam, make job, fittings, patterns, cut, job for cam, jductcam]
related: [tk-guide-send, tk-to-jdcad, cam-getting-started, cad-takeoff-jductcam]
order: 80
---
# To AlmostCAM

Makes an AlmostCAM job from the duct runs and sends it, without going through AlmostCAD.

## How to use it
1. Finish the review.
2. Click **To AlmostCAM**.
3. With more than one sheet, pick one, or **All sheets (one job)**, and click **Send to AlmostCAM**. A sheet's plan views go together.
4. Wait. A box says "Making the AlmostCAM job…" and then "Sending to AlmostCAM…".
5. AlmostCAM opens the job. A message says how it went, for example: Sent to AlmostCAM as job "Sample Set M-101": 38 of 40 pieces read, 2 to look at there.
6. In AlmostCAM, look at the pieces it marks, then generate the job.

## If AlmostCAM does not take it
A message says "AlmostCAM did not take it" with the reason. The job is saved beside the set as a .json file. In AlmostCAM, use **FILE > IMPORT** to open it.

## Tips
- Fittings are made from the takeoff standards (Preferences > Takeoff Standards in AlmostCAD).
- With all sheets in one job, each piece is named after its sheet.
- "Nothing to cut: no duct run … is in the takeoff" means every run was left out.
- To correct the duct before it is cut, send to AlmostCAD instead. See [Sending the takeoff](help:tk-guide-send).
- This button is not in the web version.

## Where it is
{{ui:SEND}}

{{show:to-jductcam}}
