---
program: suite
area: Settings and updates
kind: guide
keywords: [claude, ai, almostvector, plasma parts, dxf export, ai control, tools offered, chosen sets, short instructions, jdcad_tools, fewer tools, claude desktop, mcp, drive almostcad, automation, let claude model, add to claude desktop, claude button, activity, work version, cloud ai, switched off, other ai app, deepseek, local model, tool server, node.js, duct run, toward, sheet metal, frame members, base plate, contour flange, rip gap, build steps, shop simulation, almosttakeoff, drawing set, shop drawing, drawing sheet, duct plan, tag all, spot elevation, issue set, revision cloud, almostpdf, pdf, markups, measure, read spec, spec pdf, hangers, lay out hangers, hanger schedule, duct section, section cut, ifc, export ifc, load model, clash check, other trades]
related: [suite-troubleshoot-ai-control, suite-preferences, suite-web-version, suite-troubleshoot-did-not-answer, suite-local-ai]
order: 50
---
# AI control: Claude driving AlmostCAD

With AI control, you can ask Claude, in the Claude Desktop app, to work in AlmostCAD for you. Claude can sketch, model, check and export, in the AlmostCAD window you have open. It uses the same commands you do, so you can watch it work and change what it did.

## Setting it up

You do this once.
1. In AlmostCAD, open File > **Preferences…** and choose **AI Control**.
2. Make sure **Let Claude drive AlmostCAD through the Claude Desktop app** is ticked. It is on by default.
3. Under **Claude Desktop**, find **Connection**. If it says **Not added yet**, press **Add to Claude Desktop**. It then says **AlmostCAD is added to Claude Desktop**.
4. Press **OK**.
5. **Quit Claude Desktop completely and open it again.** It reads its list of connected programs only when it starts.

The **Status** row on the page tells you where things stand: **Checking AI control…**, **On** with the number of calls from Claude this session, or **Off**. If it says AI control needs the AlmostCAD desktop app, you are not in the installed program. See [Claude is not connecting](help:suite-troubleshoot-ai-control).

## Offering fewer tools

AlmostCAD offers Claude every tool it has, which is a lot to read for a small model (a local model run through another AI app, for example). On the same page you can offer less:
1. Set **Tools offered** to **Chosen Sets**.
2. Tick the sets the work needs: **Core** (state, bodies, measure, undo, pictures, the document), **Modeling**, **PRINT**, **MANUFACTURE**, **CUT**, **Surfaces and Form**, **RENDER and ANIMATION**, **SIMULATION**, **Scripts and add-ins**, **Part drawings**, **Duct and TAKEOFF**, **AlmostPDF**, **AlmostVector (the new one)** and **AlmostTakeoff (drawing sets)**. Every set but AlmostPDF, AlmostVector and AlmostTakeoff brings the Core tools with it.
3. Tick **Short instructions** to send a short version of AlmostCAD's instructions too.
4. Press **OK**, then quit Claude Desktop and open it again.

**All Tools** (the default) offers every tool, as before. A tool that is not offered is refused with a message that says so.


In Claude Desktop, ask in plain words: "Sketch a 12 by 8 rectangle and extrude it 2 inches", "Make a flat pattern of this", "Run the fab check", "Export a drawing PDF", "Add a square to round transition, 24 by 12 to 14 round".

- If AlmostCAD is closed, Claude's first request starts it.
- AlmostCAD's tab comes to the front when Claude works.
- Claude can change parameters, add and edit features, measure, make flat patterns, cut lists and bills of materials, run the fab check, set the look of the design, make drawings and export files. It can also work in the SHOP and TAKEOFF workspaces.
- Claude works through the real command dialogs, so a change previews, is checked, lands on the **timeline** and undoes like one you made by hand. A change that fails is undone again.
- **Duct runs:** ask for the run in plain words, with sizes, heights and which way it goes: "a 24 by 14 main, 9 feet up, heading east 20 feet, then a tee with a 12 by 14 branch going north". Claude places one fitting at a time, each one connected to the opening of the fitting before it. After each fitting, AlmostCAD tells Claude where that fitting's openings are, which way each one faces and whether it is free. Claude can name the direction to turn ("up", "+X") and AlmostCAD works out the elbow's Turn or the tee's Rotate.
- AlmostCAD stops a fitting Claude puts on an opening that already has a fitting on it, a rectangular fitting on a round opening (or round on rectangular), and a new fitting with nowhere to go. Claude is told why, so it can fix the call.
- **Modeling:** after each feature, AlmostCAD tells Claude the size of each body it made or changed, where its corners are and its volume, and where a new construction plane or axis is. Once the design has a body, Claude has to say whether a new extrude, box or cylinder is a body of its own, joins, cuts or intersects: left to the default, it would join a body it touches. When Claude makes a hole and does not say which way it goes, AlmostCAD points it into the metal and says so, even when the sketch is on the plane under a plate.
- AlmostCAD stops a cut that takes nothing off (from a face, a positive distance runs out of the metal), a face named only by the way it faces when several faces at different heights face that way, an edge point that is far from every edge or as near one edge as another, an arc end that is not on its circle, and a bare number between two lines that are almost parallel (a distance or an angle?). Claude is told the faces, edges or numbers it can choose from. When a call fails, nothing was added, so Claude does not undo.
- **Sheet metal and steel:** after Insert Frame, AlmostCAD tells Claude where each member runs and how big it is across, and says when a beam lies on its side. Claude can put a **Base Plate / End Cap** on either end of a member, and **Lengthen/Shorten** the end nearest a point it gives. A contour flange takes lines and arcs that meet end to end, even when Claude drew them one at a time. AlmostCAD stops edges picked along a sheet without saying which face they are on (each side of a sheet has an edge on both faces, and a flange goes the way of the face its edge is on), Convert to Sheet Metal from an end or side face, and a rip gap less than twice the sheet's thickness. With no gap given, a rip Claude makes is at least twice the thickness, rounded up to the next 1/64 in. A steel size AlmostCAD does not know gets a list of sizes like it.
- **Assemblies and the SHOP:** two parts placed at two spots on one face are two parts, and hardware that repeats gets its own names ("Screw", "Screw (2)"). AlmostCAD stops a parameter named like a joint's position when the design has no such joint, a motion study step for an axis the design does not have, a SHOP simulation of a piece that machine does not work (the SHOP would show a sample instead), and **Make Steps** when the design has build steps already, unless Claude says to replace them. When Claude saves, AlmostCAD tells it if the design took the file's name.
- **Takeoffs:** in the TAKEOFF workspace Claude edits the takeoff through the pieces AlmostCAD lists for each duct line. A takeoff's plan points are in feet, and every point and distance Claude gives an edit is in inches; a refusal about a point or a distance says which one it expects. A takeoff plays as it opens, so AlmostCAD tells Claude how many items are read and that the problems list covers only those until it reads them all. After an edit it says where a point landed on the duct, which lines have new piece numbers, which end turned when Claude connected a duct, and what else went with a delete. Claude can lay out the hangers, list them with their sizes and rod lengths, and add, move or delete one, each one step in Undo. It can write what is built as an IFC file, with its own length unit, level, placement and groups for that file. It can load another trade's model by its path, show or hide its trades, check the duct against it and get each clash with how deep it goes (or how far off it is) and what it hits, and accept a clash that is fine as it is.
- **Building:** in the BUILDING workspace Claude can open an architect's IFC or Revit model, list its levels and elements, read an element's properties and a level's rooms with their ceiling heights, switch between the plan and 3D, show or put away what the view shows, read the counts, write the element list as a CSV, and put the building's rooms into the open takeoff (when the takeoff's level is not clear from the takeoff, Claude names the level). It can also draw and edit the building as you do: start a new building, add levels, grids, walls, doors, windows, floors, ceilings, roofs, rooms and stairs, change or delete walls, doors, windows and the other elements (not levels or shapes), move or copy walls, floors, ceilings, roofs, stairs and grid lines (a wall's doors and windows go with it), but not rotate, make a type, export the building as an IFC file, and look at a picture of the plan or the 3D view. Each change is one step that Undo takes back.
- **Several designs:** AlmostCAD keeps several designs open, a tab each, and Claude works on the one you see. It can list the open designs, switch to one, and close one. When Claude starts a new design or opens a file, that design gets a tab of its own and the designs already open stay as they are. A design that is open already comes to the front instead of opening twice. Claude closes a design with unsaved changes only when it saves it first or you told it to throw the changes away. See [Working with several designs](help:cad-guide-several-designs).
- **AlmostTakeoff:** Claude can open a drawing set in AlmostTakeoff, read it, look at its sheets, accept rows, leave rows out or change values, and send a sheet's takeoff to **TAKEOFF**. A value Claude changed stays to check, marked AI, until you accept it, and Claude never changes a row you checked yourself. AlmostTakeoff opens the set Claude names as a tab of its own, next to the sets already open, and reads it with no question asked. A set that is open already comes to the front instead of being read again. Claude works on the set you see. It can list the open sets with their folders (two sets of one name are told apart), bring one to the front, or close one. While a dialog or a task holds AlmostTakeoff, Claude is told which one and waits for it. See [Working with several sets](help:tk-guide-several-sets). The new AlmostTakeoff has no such dialogs or tasks to wait for, and it cannot yet send a job to AlmostCAM or stop a reading part way: see [Try the new AlmostPDF, AlmostVector and AlmostTakeoff](help:suite-new-programs-preview).
- **Shop drawings (DRAWING):** Claude can make the shop drawing from a takeoff and finish its sheets. It can read a sheet (its views, the pieces and their numbers, the labels), crop a duct plan, show the hangers on it, cut a section through it (it gives the line's ends and the way it looks, and gets back each straight duct the line cuts with its size, top and bottom), add the construction table, legend, piece list and hanger schedule, renumber the pieces, run the Shop Drawing Check, tag, add spot elevations, dimensions, notes, drafting and revision clouds, and export. Issuing a set stays yours: Claude shows what an issue would change and issues only when you tell it to, with your revision, date, description and initials. It fills in the leakage classes and test pressure of the construction table only with values you give it from the specification, or that it read in the job's spec PDF with Read Spec.
- **AlmostPDF:** Claude can open a PDF in AlmostPDF, read its pages, text, markups and scales, look at a page, add and change markups, measure to scale, work the page tools and export copies. Each change is one step on AlmostPDF's undo list. It saves over your file only when you tell it to. AlmostPDF opens the PDF Claude names, with no question asked.
- **AlmostVector:** with the new AlmostVector, Claude can open a drawing (.avec, SVG or DXF), read its layers and shapes in inches, look at it, draw lines, arcs, circles, rectangles, polygons and paths with true arcs, move, rotate, scale, offset, combine and delete shapes, work its layers, add text and export DXF, SVG, PDF and PNG files. Its DXF files are in inches, with true circles and arcs. Each drawing or editing change is one step on AlmostVector's undo list. It saves over your drawing only when you tell it to. See [Try the new AlmostPDF, AlmostVector and AlmostTakeoff](help:suite-new-programs-preview).

## Using another AI app

Other AI apps that can use a tool server (MCP), such as an app that runs DeepSeek or another model on your PC, can drive AlmostCAD the same way. Tick **Let Claude drive AlmostCAD through the Claude Desktop app** as above: the same box serves every app. Then add AlmostCAD in that app as a local (stdio) tool server:

- The program: AlmostCAD itself, `%LOCALAPPDATA%\Programs\AlmostCAD\AlmostCAD.exe` (where the installer puts it), with the environment variable `ELECTRON_RUN_AS_NODE` set to `1`. If the app has no place for environment variables, use `node` instead (Node.js, free from nodejs.org).
- The argument: AlmostCAD's bridge, `%APPDATA%\AlmostCAD\mcp\jdcad-mcp.cjs`. AlmostCAD puts the current one there each time it starts. To see it, paste `%APPDATA%\AlmostCAD\mcp` into File Explorer's address bar.

To offer fewer tools to such an app, set the environment variable `JDCAD_TOOLS` to a comma list of sets or tool names: `core`, `model`, `print`, `cam`, `cut`, `surfaces`, `render`, `sim`, `scripts`, `drawing`, `duct`, `pdf`, `vector`, `sets`. For example `model,print` offers the modeling and printing tools with the Core ones. Set `JDCAD_SHORT_INSTRUCTIONS` to `1` for the short instructions.

If AlmostCAD is closed, the app's first request starts it, also when the program is `node`: AlmostCAD saves where it is each time it starts, and the bridge also looks where the installer puts it. If it still cannot find AlmostCAD, set the environment variable `JDCAD_EXE` to the full path of AlmostCAD.exe, or open AlmostCAD yourself first.

## Watching what Claude does

After Claude's first call, a **Claude** button shows in the app bar. Its dot pulses while a call runs. Click it to see **Claude activity**: the last calls, how long each took, and whether any failed. It also has **AI Control Settings…**.

## What it will not do

- It will not interrupt you. If a window is open, you are inside a sketch, or a command dialog is waiting, Claude is refused, not made to wait, and says so. When AlmostCAD starts with **RECOVER UNSAVED WORK** open, Claude is told that choice is yours: pick **Open Recovered**, **Open Last Saved** or **Discard** for each design (or **Later**), then Claude can go on.
- A script Claude runs for you cannot ask you anything. If the script asks a question, opens a dialog or a file window, or asks for the network, that step is refused at once and the script stops. Run such a script yourself from **Scripts and Add-Ins**. It can call again once you are done. For example: AlmostCAD has the "(name)" window open, or a sketch is open for editing: finish it with **Finish Sketch**, or press OK or Cancel in the dialog, and ask again.

## Keeping it safe

- Only programs on **this PC** can reach AlmostCAD. Web pages are refused.
- The small file AlmostCAD writes so a program can find it (the AI control settings file, with the port and a key that changes on every start) sits in your own AlmostCAD settings folder. It is written so only you can read it, but on Windows that setting (mode 0600) does not make it owner-only, so the folder's own permissions are what protect it.
- Every change goes on the timeline. {{key:Ctrl+Z}} undoes it.
- The suite does not mark files as controlled and does not check them. When Claude, or another AI app, opens a design, a drawing set or a PDF it names, AlmostCAD, AlmostTakeoff and AlmostPDF open and read it with no question. What an AI app may be given is your call: do not point one at a file you are not allowed to share with it.
- Untick **Let Claude drive AlmostCAD…** and press OK to turn it off. AlmostCAD stops listening for Claude.

## In the work version

The copy of AlmostCAD installed at work has cloud AI switched off for good. The **AI Control** page shows the box unticked and grayed out, with **Off · Switched off in the work version of AlmostCAD** under **Status**. It cannot be turned on there, and there is no **Add to Claude Desktop** button. That copy never listens for Claude and never reads or changes Claude Desktop's settings. Home and **About AlmostCAD** say **(work version)** after the version number.

AlmostTakeoff's [local AI](help:suite-local-ai) is not cloud AI. It only talks to this PC or another PC on the shop's own network, so the work version keeps it.

## Good to know

- AI control is for the desktop program. It is not in the [web version](help:suite-web-version).
- When AlmostCAD updates, its entry in Claude Desktop's list is refreshed by itself, but only if AI control is on and AlmostCAD was already added. It never adds itself where you have not.
- When you press **Add to Claude Desktop**, AlmostCAD keeps a backup copy of Claude Desktop's settings file first, and leaves the file alone if it cannot read it.
