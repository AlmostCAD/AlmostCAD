---
id: vec-getting-started
title: Getting started with AlmostVector
program: jdvector
area: Drawing
kind: start
keywords: [almostvector, jd vector, vector drawing, first steps, screen, panels, welcome, plate, dxf]
related: [vec-guide-navigation, vec-guide-files, vec-guide-dxf, vec-keys, suite-hub]
order: 1
summary: What AlmostVector is, how to open it, the parts of the screen and your first drawing in five steps.
---
# Getting started with AlmostVector

AlmostVector (formerly JD Vector) is the suite's drawing program for flat parts. It has a pen, shapes, layers, Pathfinder and the usual shortcuts. It is built for the shop: **arcs stay true arcs from the drawing to the DXF**. A hole goes out as one CIRCLE and a rounded corner as one ARC, so your plasma table's software cuts a real arc and not a string of short lines.

## Open it
1. Start AlmostCAD. On the Home screen click the **AlmostVector** tile. It opens as a tab, like AlmostCAD, AlmostTakeoff and AlmostPDF.
2. To open a file, press {{key:Ctrl+O}} in AlmostVector. A .jdv file you double-click in your folders opens in AlmostVector too. See [Opening files from your folders](help:vec-open-with).

## Find your way around the window
- **Menu bar** along the top: File, Edit, Object, Select, View, Window and Help.
- **Tool strip** down the left. Each button is a group of tools. A small triangle in its corner means more tools are in it: click the triangle, press and hold the button, or right-click it to see them.
- **Options bar** under the menu bar. It shows the settings of the tool you are using, like the corner radius for the Rectangle.
- **Rulers** along the top and left of the drawing, and the **artboard**, the sheet you draw on.
- **Panels** down the right: Properties, Align, Pathfinder, and docked at the bottom INFO and Layers. The Window menu shows or hides each one.
- **Status bar** along the bottom: the pointer's position, what is selected, a line of words about the tool you are using, and the zoom box. Type a percentage in the zoom box and press {{key:Enter}}, or pick one from its list.

> Tip: The words in the status bar change as you hold {{key:Shift}}, {{key:Alt}} or {{key:Ctrl}}. They tell you what the next click will do.

## Your first drawing in five steps
1. Pick **New…** from the File menu ({{key:Ctrl+N}}). Give the drawing a name and pick a size from the list (Letter, a 4' x 8' sheet, and so on) or type the Width and Height. The window starts at 11 x 8 1/2 inches. Click **Create**.
2. Pick the **Rectangle** tool (press {{key:M}}). Click on the artboard without dragging. A box asks for the Width, Height and Corner radius. Type them and click **OK**.
3. Pick the **Ellipse** tool (press {{key:L}}). Click inside the rectangle and type 1 for the Width and 1 for the Height. That is a 1" hole.
4. Press {{key:Ctrl+S}} and pick a name and a folder. The drawing is saved as a .jdv file.
5. Pick **Export DXF…** from the File menu, under **Export**. Leave the file type on **Lines and arcs (CNC, R12)**, click **Export** and pick where to put it.

For the same thing step by step with the buttons lit up, run the walkthrough "Draw a plate with a hole and export the DXF" from the Help page.

## Good to know
- Everything is in inches, with Y up and the origin at the bottom-left of the artboard. You can change how lengths are shown (fractions, decimals, millimeters, points) in {{ui:Edit › Preferences…}}.
- Type sizes the shop way: 3-1/8, 2'-6", 25mm. See [Preferences](help:vec-prefs).
- Every change can be undone with {{key:Ctrl+Z}}. One drag is one step.
- AlmostVector keeps a copy of unsaved work and offers it back after a crash. See [Recovering unsaved work](help:vec-recovery).
- The list of every key is in [Keyboard shortcuts](help:vec-keys) and in Help > Keyboard Shortcuts… inside AlmostVector.

## Where it is
{{ui:Home › AlmostVector}}
