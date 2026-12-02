---
id: vec-prefs
title: Preferences
program: jdvector
area: Edit menu
kind: reference
commands: [edit.preferences]
keywords: [preferences, settings, units, fractions, decimal, millimeters, coordinates, y down, mouse wheel, nudge, scale strokes, scale corners, grid size, autosave, snap distance]
related: [vec-guide-navigation, vec-guide-guides, vec-recovery, suite-preferences]
order: 91
summary: Every setting in AlmostVector's Preferences window and what it does.
---
# Preferences

Open {{ui:Edit › Preferences…}} or press {{key:Ctrl+,}}, the same key as AlmostCAD's Preferences. Click **OK** to keep your changes. A number that will not read stays marked in its box, and the window's error line says why.

## Units and coordinates
- **Units:** how lengths are shown. **Fractions of an inch** (the default, like 3 1/8"), **Decimal inches**, **Millimeters** or **Points**. An example line shows how a length will look. Typing always accepts shop notation: 3-1/8, 2'-6", 25mm, 1.5in, .75.
- **Coordinates:** **Y up — origin at bottom-left (CAD)** (the default) or **Y down — origin at top-left**. The rulers, the X and Y fields and the status bar count from the artboard corner this names.

## Navigation
- **Mouse wheel:** **Zooms** (the default) or **Scrolls**. See [Zoom and move around the drawing](help:vec-guide-navigation).

## Moving
- **Nudge distance:** how far an arrow key moves the selection. Default 1/16".
- **Shift+arrow moves:** times the nudge distance. Default 10.
- **Scale strokes:** line weights grow and shrink with the shape when you scale it. Off by default.
- **Scale corners:** rounded corners grow and shrink with the shape. Off by default.

## Grid
- **Grid size** (default 1") and **Subdivisions** (default 8, from 1 to 100). Shown with {{ui:View › Grid}}.

## Saving
- **Autosave every (minutes):** a copy of unsaved work is kept this often. 0 turns it off. Default 5. See [Recovering unsaved work](help:vec-recovery).

## Snapping
- **Snap distance (pixels):** how close the pointer must come to a point or a guide to snap to it, and to a line or a point to pick it by clicking. Default 6. The switches are in the View menu. See [Guides, rulers, the ruler origin and snapping](help:vec-guide-guides).

Settings are kept for this computer between runs.
