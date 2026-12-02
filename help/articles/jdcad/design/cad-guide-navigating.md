---
program: jdcad
area: DESIGN
kind: guide
commands: []
keywords: [orbit, pan, zoom, rotate view, fit, zoom to fit, view cube, look at, named view, home view, display settings, realistic, shaded, wireframe, ortho, perspective, grid, mouse scheme, shadows]
related: [cad-getting-started, cad-guide-selecting, cad-prefs]
order: 2
---
# Navigating and viewing

This guide shows how to move around the model, look at it from a side, save a view and change how it is drawn.

## Move with the mouse
1. **Orbit:** hold {{key:Shift}} and drag with the middle button.
2. **Pan:** drag with the middle button.
3. **Zoom:** roll the wheel. It zooms toward the cursor, so point at what you want to see closer.
4. **Zoom in a box:** {{key:Ctrl+Shift}} with the middle button zooms. For a box, use **Zoom Window** from the Zoom button in the nav bar.
5. **Fit:** press {{key:F6}} or double-click the wheel. Everything fits on screen.

If your mouse is different, pick another scheme on the **General** page of Preferences. The Pan, Zoom and Orbit shortcuts can each be set to Standard, Middle-drag orbit, Function keys, Shift + Alt drag, Right-drag orbit or "Artifact style (left orbit)". **Restore Default Navigation** puts the mouse back to Standard, the one above.

## The nav bar
The nav bar sits at the bottom of the screen.
| Button | What it does |
| --- | --- |
| Orbit | **Constrained Orbit** keeps up as up. **Free Orbit** turns any way. |
| Look At | Pick a face or a plane. The view turns to face it straight on. |
| Pan, Zoom | The same as the mouse. Zoom has **Zoom** and **Zoom Window**. |
| Fit | Fits everything on screen. |
| Display Settings | The menu below. |
| Grid and Snaps | **Layout Grid**, and **Incremental Move (sketch snap)**. |

## The ViewCube
The cube in the corner shows which way you are looking.
1. Click a face to look from that side. Click an edge or a corner to look from there.
2. Click the house button to go to the home view.
3. When you are looking at a face, the roll arrows turn the view in steps.
4. The caret opens a menu: **Go Home**, **Orthographic**, **Perspective**, **Perspective with Ortho Faces**, **Set current view as Home** and **Reset Home**.

## Named views
The browser keeps a list of named views: Top, Front, Right and Home, plus any you save.
1. Turn the model the way you want.
2. Open the **Display Settings** menu and click **Save Named View**.
3. Double-click a view in the browser to go back to it.
4. Right-click a view to **Rename** or **Delete** it.

## Display Settings
| Setting | Choices |
| --- | --- |
| Visual Style | **Shaded with Visible Edges Only**, **Shaded**, **Wireframe**. |
| Environment | Photo Booth, Grey Room, Dark Sky, Tranquility Blue, Infinity Pool, River Rubicon. |
| Effects | Environment Dome, Ground Shadow, Ambient Occlusion, Anti-Aliasing. |
| Camera | **Orthographic**, **Perspective**, **Perspective with Ortho Faces**. |
| Graphics Preset | **Performance**, **Quality**, **Custom**. |
| Ground Grid | Shows or hides the ground grid. |

For a realistic look, pick **Quality**. It turns on Ground Shadow, Ambient Occlusion and Anti-Aliasing. **Performance** is faster on a slow computer, and it greys out Environment and Effects.

> Tip: The camera setting changes only how you see the model. It never changes the model.

## In a sketch
A new sketch turns the view to look straight at it. If you lose it, click **Look At** in the sketch palette.
