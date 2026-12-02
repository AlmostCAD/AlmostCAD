---
program: jductcam
area: Troubleshooting
kind: troubleshoot
commands: []
keywords: [python missing, python not found, could not start, no python, python path, exit code 9009, py, install python, python box, preferences duct, python3]
related: [cam-open-from-hub, cam-troubleshoot-not-found, cam-troubleshoot-stopped]
order: 131
summary: The AlmostCAM tab says "AlmostCAM could not start" because Python was not found on this PC.
---
# Python is missing

AlmostCAM is written in Python. The hub starts it with Python, so Python has to be installed on the PC.

## What you see

The AlmostCAM tab shows **AlmostCAM could not start** with a line such as:

**Python was not found on this PC (AlmostCAD looked for "python").**

and under it: "Check that Python is installed, or start it with its start file, then try again."

Two buttons: **Try Again** and **Find Folder…**.

## Steps

1. Install Python on this PC if it is not there. AlmostCAM uses only the standard parts of Python, so it needs nothing extra. The picture of the nest (a PNG) is the one optional part, and AlmostCAM works without it.
2. Close and reopen the hub, so it sees the new Python.
3. In the AlmostCAM tab, press **Try Again**.

If Python is installed but under a different name or folder:

1. Open Preferences and choose the **Duct** page.
2. In the **Python** box, type the full path to python.exe, or the name that works in your command window.
3. Press **Try Again**.

The box shows "python (default)" when it is empty. Blank means the hub runs `python`.

## A different message

If the hub starts Python but the line after "could not start" is something else, it is what AlmostCAM printed as it stopped, and the number is the exit code. For example:

- "AlmostCAM stopped as it started (exit code 1): …": the end of the line says why, such as a port that is already in use. Change the **Port** in Preferences or close the other program.
- "AlmostCAM did not answer on port …": Python ran but AlmostCAM never answered in 25 seconds. See [AlmostCAM stopped](help:cam-troubleshoot-stopped).

## Start it yourself

You can also start AlmostCAM with its start file, in its own window. The hub then uses that one, as long as it answers on the port. See [Opening AlmostCAM from the hub](help:cam-open-from-hub).

> Tip: The hub keeps what AlmostCAM printed in a log file in AlmostCAD's data folder. The last line of it is the one shown on the panel.
