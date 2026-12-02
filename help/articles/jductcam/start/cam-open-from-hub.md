---
program: jductcam
area: Hub
kind: guide
commands: []
keywords: [open ductcam, start almostcam, home tile, tab, server, port 8474, find folder, preferences duct, python, engine, start bat]
related: [cam-getting-started, cam-troubleshoot-not-found, cam-troubleshoot-python, cam-troubleshoot-stopped, suite-hub]
order: 2
summary: How the hub opens AlmostCAM, what it does on the first start, and what to do with the folder and port settings.
---
# Opening AlmostCAM from the hub

AlmostCAM is a Python program that runs on your PC and shows its screens in a hub tab. The hub starts it for you, so you do not need a command window.

## How to open it

1. Start the hub. It opens on Home.
2. Click the **AlmostCAM** tile. (Its line on Home reads "Duct flat patterns, coil nesting and G-code for the plasma table.")
3. A tab called AlmostCAM opens and shows **Starting AlmostCAM…** with the line "Its engine runs on this PC. The first start takes a few seconds."
4. When the engine answers, the AlmostCAM screens appear in the tab.

The hub waits up to 25 seconds for the engine. Use {{key:Ctrl+Tab}} to move between Home and the tabs. See [The hub](help:suite-hub).

## What the hub does behind the tab

1. It asks whether an AlmostCAM engine already answers on the port (the usual port is 8474). If you started it yourself with the shop's start file, the hub simply uses that one.
2. If nothing answers, it looks for the AlmostCAM folder, the one that holds AlmostCAM's program file.
3. It starts the engine there with Python, without opening a browser window, and shows the page in the tab.

It looks for the folder in this order: the folder you chose with Find Folder…, the **AlmostCAM folder** setting in Preferences, then the usual places on the Desktop and in Documents.

## Settings

Open Preferences and choose the **Duct** page. The AlmostCAM section has three boxes:

| Setting | What it does |
| --- | --- |
| AlmostCAM folder | The folder that holds AlmostCAM's program file. Blank means the hub looks on the Desktop. |
| Port | The port the engine listens on. The box falls back to 8474 if you type something that is not a port number. |
| Python | The program that runs AlmostCAM. Blank means the default, python. |

## Closing it

Closing the AlmostCAM tab stops the engine only if the hub started it. An engine you started yourself keeps running. Quitting the hub also stops an engine the hub started.

## What you will notice in the tab

- A question the page asks (such as the name box for SAVE AS…) appears as a window inside the AlmostCAM page. You can drag it, minimize it to the tray at the bottom, or close it.
- Links that go outside AlmostCAM open in your web browser.
- The first-cut checklist opens in a window inside the page, with COPY and PRINT buttons.

> Warning: AlmostCAM keeps a few small things in the storage of the browser that shows it: your favorite fittings (the stars), the tile size, the layout of the panes and the ticks on the setup checklist. The hub's tab and Chrome have separate storage, so a favorite you starred in Chrome is not in the hub's AlmostCAM until you star it there. Your jobs, remnants, presets and Shop Standards are kept on the PC, so the hub and a browser tab both see them. See [Saving and opening jobs](help:cam-jobs-saving).

If the tab shows a message instead of the screens, see [AlmostCAM not found](help:cam-troubleshoot-not-found), [Python is missing](help:cam-troubleshoot-python) or [AlmostCAM stopped](help:cam-troubleshoot-stopped).
