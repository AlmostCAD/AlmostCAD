---
program: jductcam
area: Job Files
kind: guide
commands: []
keywords: [generate job, write files, make the program, output folder, out, save the cnc, get the file to the table, usb, send to plasma, post]
related: [cam-output-files, cam-job-files-screen, cam-gcode-output, cam-troubleshoot-fitting, cam-guide-first-job]
order: 104
summary: Press GENERATE JOB to write the cut programs and other job files, and what to do with them next.
---
# GENERATE JOB

Until you press **GENERATE JOB**, nothing is written to disk. The job bar button and the button on the Job Files tab do the same thing.

## Steps

1. Check the **JOB #**. It names the output folder and every file. Use letters, numbers, dashes and underscores.
2. Check the Nest tab and the Cut Programs tab.
3. Press **GENERATE JOB**.
4. If some items cannot be cut, a window **GENERATE THE REST?** lists them. Read it. **GENERATE THE REST** cuts everything else. **CANCEL** goes back so you can fix them.
5. The engine writes the files and opens the **Job Files** tab with the list.
6. Read the line **Written to** under the table. That is the folder.

## What is written

For each job: one cut program (.cnc) per sheet, one nest drawing (.dxf) per sheet, two files of piece labels, a job report and a job snapshot. If items were skipped, a list of them too. See [The files a job writes](help:cam-output-files). The printed reports, such as the SHOP TICKET and CUT LIST, are made from the Job Files tab.

## Getting the program to the table

AlmostCAM writes the file. It does not send it to the machine. Open the folder (OPEN FOLDER on the Job Files tab) or download the .cnc file for each sheet, and move it to your plasma table the way your shop moves legacy files. The DXF is there if you would rather import the nest.

Before you cut:

1. Open the program on the Cut Programs tab and check the F line and the end of the program.
2. Check the flags. Anything marked VERIFY needs a first article.
3. Read the job report for WARNING lines.
4. If a sheet used a saved remnant, GENERATE marks that remnant used.

## If it fails

| Message | What it means |
| --- | --- |
| Add at least one item first. | The job has no items. |
| NOTHING WAS WRITTEN — … | A red banner on the Job Files tab. The text after the dash says what the engine refused. Press **RETRY** after you fix it. See [A fitting that will not generate](help:cam-troubleshoot-fitting). |
| the cut engine is not answering, so press RETRY when it is back | AlmostCAM's engine stopped. Your takeoff is safe. See [AlmostCAM stopped](help:cam-troubleshoot-stopped). |
| job number must be alphanumeric | The JOB # has a space or a character that is not a letter, number, dash or underscore. |

## Tips

- Generating again with the same JOB # writes the files again into the same folder, over the old ones.
- Change the JOB # to keep a second version.
- To cut one spoiled piece again, use RECUT on the Job Files tab. See [The Job Files screen](help:cam-job-files-screen).
