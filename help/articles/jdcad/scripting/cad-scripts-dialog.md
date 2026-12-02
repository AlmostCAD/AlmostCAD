---
program: jdcad
area: DESIGN
kind: command
commands: [scripts.dialog]
keywords: [scripts, add-ins, addins, macro, javascript, run a script, plugin, run on startup, my own commands, shift+s]
related: [cad-guide-writing-scripts, cad-guide-making-addins, cad-scripts-textcommands, cad-scripting-api]
order: 110
---
# Scripts and Add-Ins

Scripts and Add-Ins runs your own JavaScript in AlmostCAD. A **script** runs once, when you click Run. An **add-in** stays on while AlmostCAD is open and puts commands of its own on the ribbon. Everything one script run, or one click of an add-in's command, changes in the design is one undo step.

{{ui:DESIGN › UTILITIES › ADD-INS › Scripts and Add-Ins}} · {{key:Shift+S}} · {{show:scripts.dialog|Show me}}

## The window
The window has two tabs, **Scripts** and **Add-Ins**. Each lists what is in your scripts folder, with the one you pick described on the right: its name, its description (or "No description"), its version and who wrote it. An add-in also lists its commands and has the **Run on Startup** check box. The window stays open beside the model, so you can watch what a script does. **Close** or Escape closes it.

A row says **Running** or **Stopped** for an add-in. A row that cannot run here is gray, and its tip and the details say why: an add-in whose manifest says it needs a part of AlmostCAD this copy does not have (`"needs": ["sketch-text"]`) says which.

## The buttons
- **Run**: a script runs now; an add-in starts, and its commands go on the ribbon. Double-click a row, or press Enter on it, to do the same. A running one shows **Stop** in its place: Stop ends it, and an add-in's commands come off the ribbon.
- **Edit**: opens the script's .js file in your editor. In the web version, and when no editor opens, AlmostCAD shows the file in its own window with **Save** and **Cancel**.
- **Details**: what it is, the version and author, its commands, what it asks for, its time limit and its folder. An add-in that uses the network has **Stop Network** or **Allow Network** there.
- **Remove**: asks first ("Remove "<name>"? Its folder goes to the Recycle Bin."), then takes it out of the folder. A running one has to be stopped first.
- **Create…**: asks for a name, then makes a new script (on the Scripts tab) or add-in (on the Add-Ins tab) from a template full of comments, and opens it in your editor.
- **Open Folder**: shows the scripts folder (desktop only).

## Where scripts live
Each script and add-in is a folder in **%APPDATA%\AlmostCAD\Scripts and AddIns** with a **manifest.json** (its name, kind, version, description, author and commands) and its .js file. The web version keeps them in the browser.

The first time AlmostCAD starts it puts two sample add-ins there, both off: **Bolt Circle** (holes evenly spaced on a bolt circle) and **Plate Marker** (a part number as sketch text on a face). Removed, a sample stays removed.

## Safe by design
A script runs in a sandbox of its own. It can reach only AlmostCAD's scripting API and the files you pick in its Open and Save windows: not the rest of your PC, and not the network. An add-in whose manifest asks for the network asks you once, and AlmostCAD remembers your answer for that add-in. Each call has a time limit (60 seconds unless its manifest says between 5 and 600; the clock stops while a dialog or a file window waits for you), so a script that never ends is stopped and says so.

## When a script fails
A message at the bottom of the window names the script, its file and the line, for example "Broken One: Broken One.js, line 3: missingThing is not defined". The same words go in the [Text Commands](cmd:scripts.textCommands) panel, with everything the script printed. What it changed before the error stays, as one undo step.

See also: [Writing a script](help:cad-guide-writing-scripts), [Making an add-in](help:cad-guide-making-addins), [Scripting API reference](help:cad-scripting-api).
