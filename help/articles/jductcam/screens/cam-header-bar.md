---
program: jductcam
area: Job bar
kind: reference
commands: []
keywords: [header, job number, project, job colour, totals, weight, coil used, generate job button, company line, pieces, sheets, neutral defaults, profile badge]
related: [cam-screens-overview, cam-generate-job, cam-standards-screen, cam-piece-label, cam-jobs-saving]
order: 10
summary: The boxes, totals and button across the top of every AlmostCAM screen.
---
# The job bar

The job bar runs across the top of AlmostCAM and stays put when you change tabs.

## What is on it

| Item | What it does |
| --- | --- |
| Company line | Next to the program name: your company name, a dot, and your machine, for example the plasma table. If the company name is empty it shows the machine alone. Set both in the COMPANY / SHOP INFO card of Shop Standards. |
| Notice tag | **NEUTRAL DEFAULTS — VERIFY BEFORE CUTTING** shows while the shop still runs on the shipped neutral numbers. It clears on its own once your own MEASURED values are saved. If your shop has its own profile, the tag reads **PROFILE:** and its name. |
| PROJ | The project name. It goes on the piece labels. The box is empty at first and shows the word "project". |
| JOB # | The job number. It names the output folder and every file, such as the cut programs. A new job starts at 1001. Letters, numbers, dashes and underscores only. |
| Color swatch | The job color. Pick one and it bands every label of the job and shows as a band along the job bar. The ✕ beside it clears it. |
| ITEMS | How many items are in the job list. |
| PIECES | How many flat pieces the engine placed on the sheets. |
| SHEETS | How many sheets (cut programs) the nest needs. |
| COIL | The coil length the job uses, in feet and inches. On a machine that cuts fixed sheets the word is **USED** and the number is the sheet length the nest uses. |
| Weight | The metal weight of all the blanks, in pounds. A dash means the engine has not answered yet. |
| GENERATE JOB | Writes the cut programs and the other job files. See [GENERATE JOB](help:cam-generate-job). |

PIECES, SHEETS, COIL and the weight are the engine's own numbers for the current nest. If the engine refuses the job, they show a dash until it can cut it.

## Tips

- The totals change as you type. You never need to refresh them.
- The weight uses the pounds per square foot of the material and gauge in Shop Standards. See [Materials and gauges](help:cam-materials).
- If the JOB # has a space or another character, GENERATE JOB writes nothing and the Job Files tab shows "job number must be alphanumeric".
- Press GENERATE JOB with no items and you get "Add at least one item first."
- A dot after the job name, to the left of the tabs, means the job has changes you have not saved. See [Saving and opening jobs](help:cam-jobs-saving).

## Where it is

The top of the AlmostCAM tab. See [The six screens](help:cam-screens-overview).
