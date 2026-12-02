---
program: jductcam
area: Jobs
kind: guide
commands: []
keywords: [send to almostcam, to almostcam, takeoff job, import job, specials, purchased not cut, plan view, all plan views, which sheet, all sheets, system, floor, drawing, change order, scope, jductcam.json, file import, drawing set]
related: [cam-jobs-saving, cam-from-almostcad, cam-open-from-hub, cam-fitting-reference, tk-getting-started, cad-getting-started]
order: 111
summary: Send a job from AlmostTakeoff or AlmostCAD's TAKEOFF workspace to AlmostCAM, what arrives, and how it shows.
---
# Jobs from AlmostTakeoff and TAKEOFF

AlmostTakeoff reads a drawing set. AlmostCAD's TAKEOFF workspace builds the duct from it. Either one can hand the duct to AlmostCAM as a job, ready to nest and cut.

## Where the buttons are

| Program | Button | Where |
| --- | --- | --- |
| AlmostTakeoff | **To AlmostCAM** | SEND |
| AlmostCAD | **Send to AlmostCAM** | {{ui:TAKEOFF › BUILD › SEND}} |

AlmostCAD's button sends "the fittings of what is built, as edited". Offsets go with their rise, and what you deleted is not sent.

## Steps: send from AlmostTakeoff

1. Review the takeoff.
2. Press **To AlmostCAM**.
3. If the set has several sheets with plans, a box titled **Which Sheet** asks which one to send. You can also choose **All sheets (one job)**. A sheet's plan views go together.
4. Wait while it says "Making the AlmostCAM job…" and then "Sending to AlmostCAM…".
5. AlmostCAM comes up in the hub and opens the job.

If you pick All sheets, each piece is named after its sheet (and the first view's mark or a number, when a sheet's views are at two scales and so make two takeoffs). A sheet with no duct run left is skipped.

## What arrives

- **The duct** as AlmostCAM items: straights, elbows, transitions, offsets, tees, taps and the other fittings AlmostCAM can cut. See [Every fitting AlmostCAM knows](help:cam-fitting-reference).
- **Sizes and quantities** worked out from the drawing, not typed again.
- **Scope tags** on every item: Drawing, Floor, System, Change order, User 1, User 2. AlmostTakeoff puts the plan's sheet number in Drawing. You can see and change them in the SCOPE section of the property boxes and sort by them above the job table. See [Job details for the label](help:cam-job-metadata).
- **Bought items** such as diffusers, grilles, VAV boxes and fire dampers are not cut. They arrive as special lines marked as purchased, for example "DIFFUSER D-1 (purchased, not cut)". They are listed on the BOUGHT OUT report in Job Files.
- Pieces made for an air device (a runout collar) carry that device's tags.

## What AlmostCAM does with it

1. If AlmostCAM is not running, the hub starts it and opens its tab.
2. AlmostCAM reads the job and checks every piece. Nothing is cut.
3. It saves the job under the takeoff's name. If the name is taken it adds " 2", " 3", up to 30 tries, and then says it already has 30 jobs with that name.
4. The AlmostCAM tab shows and the job opens, as **FILE > OPEN** would. See [Saving and opening jobs](help:cam-jobs-saving). If the screen has unsaved work, AlmostCAM asks first.

## The message you get

On success you get a note such as: Sent to AlmostCAM as job "Sample Set": 24 of 26 pieces read, 2 to look at there. If AlmostCAM could not open it by itself, the note adds "(FILE > OPEN opens it)".

"To look at there" means pieces AlmostCAM wants you to check. Open the job and look at each.

## If AlmostCAM is not available

If the hub cannot reach AlmostCAM, the job is saved as a `.jductcam.json` file beside the drawing set (or in Documents, and the note says so). Bring it into AlmostCAM later with **FILE > IMPORT JOB FILE…**. The import cuts nothing. Its report lists each piece by what happened: cut the same, cut differently, not in the takeoff, the engine cannot cut it, review, or rejected. A Two L piece too long for the table comes back as a question: **USE 4 PANELS** or **LEAVE IT AS IT IS**.

Other messages you may see:

- "Nothing to cut: no duct run … is in the takeoff": there is no duct to send.
- "AlmostCAM did not take it (…)": the reason follows in brackets.
- "AlmostCAM did not read the job" or "did not save the job": AlmostCAM answered with an error. The error text follows.

## Tips

- Check the pieces marked to look at before you generate.
- Cut one first article of any fitting flagged VERIFY.
- The web version cannot send a job. AlmostCAM is desktop only.
