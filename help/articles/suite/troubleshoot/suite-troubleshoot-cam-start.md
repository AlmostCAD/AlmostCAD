---
program: suite
area: Troubleshooting
kind: troubleshoot
keywords: [almostcam won't start, almostcam not found, ductcam, jductcam, python not found, ductcam_ui.py, find folder, try again, port 8474, engine, cam tab blank, could not start, stopped, start jductcam.bat, no flat patterns]
related: [suite-hub, suite-preferences, suite-troubleshoot-did-not-answer, cam-getting-started]
order: 30
---
# AlmostCAM will not start or cannot be found

AlmostCAM runs as its own engine on your PC, and the hub starts it when you open its tab. When it does not come up, the AlmostCAM tab shows a panel that says which of four things happened.

## "Starting AlmostCAM…"

Its engine is starting. The first start takes a few seconds. The hub waits up to about 25 seconds. If it is still stuck after that, you get one of the messages below.

## "AlmostCAM was not found on this PC"

AlmostCAD looks for the AlmostCAM folder, the one with `ductcam_ui.py` in it. It tries, in this order:
1. The folder you gave it before (kept by the hub).
2. The folder in Preferences > **Duct** > **AlmostCAM folder**.
3. Your Desktop, OneDrive Desktop, Documents and home folder, in a folder named `DuctCAM`, `DuctCAM\DuctCAM`, `JDuctCAM` or `JDuctCAM\DuctCAM`.

To fix it:
1. Press **Find Folder…** on the panel.
2. Pick the folder with `ductcam_ui.py` in it. If you pick one without it, the message says "ductcam_ui.py is not in (the folder)". Pick the folder that holds it.
3. AlmostCAD remembers it. The engine starts.

You can also type the folder in Preferences > Duct.

## "AlmostCAM could not start"

The panel shows the reason below the title. Common ones:

| It says | What to do |
| --- | --- |
| Python was not found on this PC (AlmostCAD looked for "python") | Install Python for Windows and tick "Add Python to PATH". Or type the full path to `python.exe` in Preferences > Duct > **Python**. Then press **Try Again**. |
| AlmostCAM stopped as it started (exit code …): (last line it printed) | The engine began and quit. The last line says why. A missing Python module and a port already in use are the usual causes. |
| AlmostCAM did not answer on port 8474 | The engine started but never replied. Something may be using that port. Change **Port** in Preferences > Duct, or close the other program. |
| AlmostCAM's page did not load | The engine is up but its page would not show. Press **Try Again**. |

The panel also suggests checking that Python is installed, or starting AlmostCAM by hand with the "Start JDuctCAM.bat" file that came with it. If it is already running that way, the hub finds it and uses it. Press **Try Again**.

The last lines the engine printed are kept in `jductcam.log` in `%APPDATA%\AlmostCAD`. Open it and read the end. That is the first thing to send when asking for help.

## "AlmostCAM stopped"

The engine was running and quit by itself. The panel shows its exit code and last line. **Try Again** starts it again.

## From inside AlmostCAD

Sending duct to AlmostCAM from AlmostCAD, or opening the flat patterns, needs the engine running too. If it is not, you see "AlmostCAM did not answer on port (number) — start it with Start JDuctCAM.bat". Use the **Start AlmostCAM** button in DESIGN › DUCT › ALMOSTCAM, or open the AlmostCAM tab. See [A program says it did not answer](help:suite-troubleshoot-did-not-answer).

## Quick checks

1. Open a Windows Command Prompt and type `python --version`. If Windows says it does not know python, fix Python first.
2. Is the folder you picked really the one with `ductcam_ui.py`?
3. Is anything else using port 8474?
4. Close the AlmostCAM tab and open it again. Closing it stops the engine the hub started, so the next open starts fresh.

> Note: The web version has no AlmostCAM. See [The web version](help:suite-web-version).
