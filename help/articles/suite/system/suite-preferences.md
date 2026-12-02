---
program: suite
area: Settings and updates
kind: reference
keywords: [preferences, settings, options, setup, theme, dark mode, units, fractions, shop machines, takeoff standards, auto-save, navigation, orbit, mouse, camera, mesh quality, reset windows]
related: [vec-prefs, suite-updates, suite-recovery, suite-ai-control, suite-web-version, suite-hub]
order: 30
---
# Preferences overview

Open Preferences with File > **Preferences…** or {{key:Ctrl+,}}. The list on the left has one page for each group of settings. Changes take hold when you press **OK**. **Cancel** throws them away.

At the bottom, **Restore Default Navigation** puts the navigation settings back to their first values: the Standard mouse scheme, Constrained Orbit, camera pivot on, zoom direction normal, Perspective with Ortho Faces, no animated views, no glide. The new values apply when you press OK.

## The pages

### General
- **Navigation**: Pan, Zoom, Orbit shortcuts (Standard, Middle-drag orbit, Function keys, Shift + Alt drag, Right-drag orbit, or Artifact style with left-drag orbit). A line under the page tells you the current mouse mapping. Default orbit type (Constrained Orbit or Free Orbit). Enable camera pivot. Reverse zoom direction. Smooth orbit glide. Animate view transitions. Default camera (Orthographic, Perspective, or Perspective with Ortho Faces).
- **Interface**: Theme (**Match Windows**, **AlmostCAD Dark**, or **Light Gray**). The theme drives every tab. Marking menu on right-click. **Reset sizes and positions** puts every floating window back in its default place and size, at once.
- **Design**: Auto hide sketch on feature creation.

### Units & Display
What a **new** design starts with. Length display (fractional inches, decimal inches, architectural, millimeters), Fraction precision (1/16 up to 1/128) and Decimal places. Each design can change its own later in its document settings.

### Drawing
What a **new** drawing starts with: Linear Dimension Precision and Angular Dimension Precision. Each drawing's Document Settings change its own.

### Duct
Where AlmostCAD finds AlmostCAM on this PC: **AlmostCAM folder** (the folder with ductcam_ui.py in it; blank means look on the Desktop), **Port** (8474 unless you changed it) and **Python** (blank means the default `python`). Every allowance, notch and seam number stays in AlmostCAM's shop standards.

### Shop Machines
Your machines, their limits and their speeds. The Fab Check and the SHOP workspace use them. Leave a machine blank if you do not have it.
- **Plasma table**, **Laser table**, **Turret punch**: cutting area (sheet size for the punch), rapid speed and pierce time, and an **In use** check box.
- **Press brake**: bending length, tonnage, V die openings.
- **Shear**: blade length, rated thickness in mild steel.
- **TDC machine**, **Pittsburgh machine**, **Edger**, **Beader**: roll stations, thickest sheet, feed speed.
- **Rolls**: roll length, thickest sheet, feed speed.
- **Welding table**: welding speed. **Spot welder**: throat depth.

Type sizes the usual way: `10 ft`, `1/4`, `3/8 in`, or a gauge such as `10 ga`.

### Takeoff Standards
The numbers the TAKEOFF workspace builds and checks a takeoff with. Blank uses the standard shown.
- **Checks the takeoff runs**: Connections, Fits the ceiling, Duct lines crashing, Clear of other trades, Air flow adds up, Counts vs schedules, Hangers, Make-up air, Rated walls. Untick one to turn it off.
- **Air speed**: the highest speed before a check says so, for supply, return, exhaust, outside air and runouts.
- **Fittings**: transition angles, radius elbows, offsets, joint length, damper and access door lengths.
- **Room and limits**: clearances above the ceiling and under the structure, ceiling heights, flex length, clash limits.
- **Gauge by duct width (Shop Drawing Check)**: your shop's gauge for each pressure class, by the duct's longest side. Blank: that class is not checked.

AlmostTakeoff reads these same numbers, so you set them once.

### AI Control
Lets Claude drive AlmostCAD, adds AlmostCAD to Claude Desktop, and sets the **Tools offered** (All Tools, or Chosen Sets for a model with little room) and **Short instructions**. See [AI control](help:suite-ai-control).

### Local AI
The AI models on this PC or the shop's network that AlmostTakeoff's Ask AI and AI Fill use: the brain and the worker, each a server and a model, **Set Up Models…**, **Test**, and the worker's last score. See [Local AI](help:suite-local-ai).

### Updates
Automatic checks, channel and update address (this PC's own `http://127.0.0.1` address or an `https://` one). See [Updates](help:suite-updates).

### Graphics
- **Mesh quality**: Performance, Balanced or Quality.
- **Auto-save every**: Off, 1, 2, 5 or 10 minutes. This is how often AlmostCAD keeps a [recovery copy](help:suite-recovery).

## Other places settings live

- **Home**: **Show this screen when AlmostCAD starts**. See [Home, tabs and opening files](help:suite-hub).
- **Bottom bar of AlmostCAD**: Display Settings (visual style, environment, effects, graphics preset).
- **AlmostPDF**: File > **Preferences…** has its own page. It holds Your name (goes on markups), Mouse wheel (zooms, or scrolls with Ctrl+wheel to zoom), Page layout (continuous or one page at a time), Open files showing (whole page or page width), and check boxes for keeping the tool after each markup, selecting each markup after drawing it, and snapping to the drawing's lines.
- **AlmostVector**: Edit > **Preferences…** has its own page. See [Preferences](help:vec-prefs).
- **AlmostCAM**: its own page, with its own shop standards.

## In the web version

Duct, AI Control, Local AI and Updates are left out of Preferences because AlmostCAM, Claude Desktop, models on the PC and installed updates do not apply there. Settings are kept by the browser. See [The web version](help:suite-web-version).
