---
program: jductcam
area: Troubleshooting
kind: troubleshoot
commands: []
keywords: [almostcam not found, was not found on this pc, find folder, missing, folder, tab blank, can't open almostcam, wrong folder, preferences duct]
related: [cam-open-from-hub, cam-troubleshoot-python, cam-troubleshoot-stopped]
order: 130
summary: The AlmostCAM tab says "AlmostCAM was not found on this PC". Point the hub at the right folder.
---
# AlmostCAM not found

The AlmostCAM tab shows **AlmostCAM was not found on this PC**. A line under it says AlmostCAD looks for the AlmostCAM folder, and that you point to it once and AlmostCAD remembers it.

It means the hub looked for the AlmostCAM folder and did not find one. The folder is the one that holds AlmostCAM's program files. The program itself is not damaged.

## Where the hub looks

In this order:

1. The folder you picked before with Find Folder…
2. The **AlmostCAM folder** box on the Duct page of Preferences.
3. The usual places: a folder named for the program, on the Desktop, on the OneDrive Desktop, in Documents and in your user folder.

## Steps: point the hub at the folder

1. In the AlmostCAM tab, press **Find Folder…**.
2. A box titled "Find AlmostCAM" opens. Browse to the folder that holds AlmostCAM and pick it.
3. The hub remembers the folder and starts AlmostCAM.
4. If the box says the program is not in the folder you picked, you picked the wrong one. The right folder is often one level deeper or higher.

If you would rather set it in Preferences: open Preferences, choose **Duct**, type the folder into **AlmostCAM folder**, and press **Try Again** on the tab.

## If the folder is not on this PC

AlmostCAM is a separate program folder. If it is not on this PC, the hub cannot start it. Copy the AlmostCAM folder onto this PC, then use Find Folder….

## Still stuck

- Press **Try Again** after you fix the folder.
- If the panel changes to "AlmostCAM could not start", see [Python is missing](help:cam-troubleshoot-python) and [AlmostCAM stopped](help:cam-troubleshoot-stopped).
- If you start AlmostCAM yourself with its start file, the hub will find it on the port and use it. See [Opening AlmostCAM from the hub](help:cam-open-from-hub).
