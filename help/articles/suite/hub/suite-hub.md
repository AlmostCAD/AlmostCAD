---
program: suite
area: The hub
kind: guide
keywords: [home screen, tabs, switch program, ctrl tab, close tab, reload tab, open file from explorer, double click file, drag pdf onto icon, hub, loading screen, recent files, new tab, folders, add a folder, start cards, activity]
related: [suite-getting-started, suite-ctrl-k, suite-shortcuts, suite-opening-files, suite-recovery, suite-troubleshoot-page-stopped, vec-getting-started]
order: 10
---
# Home, tabs and opening files

The hub is the window that holds all your programs. It has a tab strip across the top, a **Home** screen to choose a program, and one page for each program you have open.

## Home

After the loading screen, Home shows your files and the programs. If you turn off **Show this screen when AlmostCAD starts**, the program you used last opens instead, and you reach Home with the logo button.

**The bar at the top** shows where you are (AlmostCAD / Home / the folder you are looking at). The search box filters the file list by name as you type. **Import** brings in a CAD model, mesh or drawing file, and **Open** opens any file the suite reads, each in the program that reads it. **New** lists **New Design**, **New Takeoff** and **New Vector Drawing**.

**The left side** has three parts.
- **FOLDERS**: **All recent files** (what you opened or saved lately in every program) and the folders you added, each with the number of files in it. **Add a Folder** picks one. Right-click a folder, or press **Remove Folder** above its list, to take it off Home. This takes nothing off the disk.
- **PROGRAMS**: AlmostCAD, AlmostCAM, AlmostTakeoff, AlmostPDF and AlmostVector. A green dot means the program is open as a tab. Click one to open it, or to switch to it. Point at one to see its status: **Ready**, **Open**, **Starting…**, **Starts when you open it**, **Not found on this PC**, **Could not start** or **Stopped**.
- At the bottom: **Preferences…** (it shows {{key:Ctrl+,}}, which works inside AlmostCAD), **Help Center** ({{key:F1}}), the version number with **Check for Updates**, and the check box **Show this screen when AlmostCAD starts**. See [Updates](help:suite-updates).

**The middle** starts with the Start cards. **New Design** opens AlmostCAD and starts a new design (the card says "A new part, in inches"). **New Takeoff** opens AlmostTakeoff. **Open a PDF** asks for a PDF and opens it in AlmostPDF (in the web version it just opens AlmostPDF). **New Vector Drawing** opens AlmostVector. **AlmostCAM** opens AlmostCAM, which has its own engine and starts when you open it. Under the cards is the list of files in the folder you chose, newest first, each with its program. Click a file to open it in that program.

A folder lists only the files the suite opens (designs, CAD models and meshes, PDFs, vector drawings, drawings and building models), only the folder itself and not the folders inside it, and at most the newest 200. Home reads only the name, date and size of each file.

**The right side** has **Activity**, **What's New** and **Walkthroughs**. Activity lists the files you opened or saved (the same recent files as **All recent files**, newest first, up to 12 rows) and the jobs you sent to AlmostCAM since AlmostCAD started. It lists nothing else. What's New shows the first lines of the notes for the version you are running, with a link to all of them. Walkthroughs link to the step-by-step guides in the Help Center.

The update banner appears at the top of the middle when a new version is downloading, ready, or just installed.

In a narrow window the three parts stack: the middle, then the right side, then the left side.

> Note: The web version has no folders and no **Open** or **Import** buttons, because a browser cannot list your folders. Home shows the programs in the web version, their Start cards, your recent files, Activity and What's New.

## Tabs

- The round logo at the left of the strip is the Home button. The **+** button also takes you to Home, to open another program.
- Click a tab to switch to it. Click the **x** on a tab, or middle-click the tab, to close it.
- Right-click a tab for **Close** with the program's name (for example **Close AlmostPDF**), **Close Other Tabs**, and **Reload** with the program's name (every program but AlmostCAD has it).
- {{key:Ctrl+Tab}} goes to the next tab and {{key:Ctrl+Shift+Tab}} goes back. Home comes first in the order, then the tabs left to right, and it wraps around.
- The search button at the right of the strip is {{key:Ctrl+K}}. See [Ctrl+K command search](help:suite-ctrl-k).
- A small mark appears at the right of the strip while an update is downloading or ready. Click it to go to Home.
- The window title says what you are looking at. For AlmostPDF, AlmostVector, AlmostTakeoff and AlmostCAM it is the document, the program, then AlmostCAD. For AlmostCAD it is just the design name. On Home it is AlmostCAD.

All the programs keep working while another tab shows. A long rebuild or export in AlmostCAD carries on when you look at AlmostPDF.

## Closing

- Closing the AlmostCAD tab with unsaved changes asks **Save changes to (name)?** with **Save**, **Don't Save** and **Cancel**. With several unsaved designs open it asks once, **Save changes to 2 designs?**, with their names under it, and **Save** saves them all. AlmostPDF and AlmostVector ask the same way for their own files, for example **Save changes to 3 drawings?**.
- AlmostTakeoff keeps your review as you go, so closing its tab does not ask.
- Closing the AlmostCAM tab stops the engine the hub started for it. An engine you started yourself keeps running.
- Closing the whole window asks the same questions, one program at a time.

## Opening files

See [Opening files](help:suite-opening-files) for double-clicking a design in Explorer, dragging a PDF onto the icon, and the Open commands in each program. [AlmostVector](help:vec-getting-started) is the program for drawing flat parts.

## If a tab stops

If a program's page stops unexpectedly, a message offers **Reload** or **Close the tab**. See [A tab stopped unexpectedly](help:suite-troubleshoot-page-stopped).
