---
program: jductcam
area: Takeoff
kind: reference
commands: []
keywords: [palette, fitting tiles, favorites, favourites, star, search, families, straight duct, radius elbow, transition, square to round, offset, tap, est, display only, custom part, dxf]
related: [cam-fitting-catalogue, cam-fitting-reference, cam-fitting-straight, cam-fitting-transition-offset, cam-takeoff-screen, cam-job-items]
order: 21
summary: The FITTING LIBRARY on the left of the Takeoff tab: tiles, search, filters, favorites and sizes.
---
# The fitting library

The panel at the top left of the Takeoff tab is the **FITTING LIBRARY**. It is a grid of more than 130 tiles, one per fitting, sorted into 14 families.

## How to use it

1. Click an item in the JOB ITEMS list.
2. Click a tile in the library. The selected item becomes that fitting, and a message says what changed, with **UNDO**.
3. The right-hand boxes change to the fields that fitting needs.

The lit tile is the fitting of the selected item. With no items yet, clicking a tile creates the first one.

To add a new item and choose its fitting in one go, press **+ ADD** under the JOB ITEMS list. The full-size picker opens, called **CHOOSE A FITTING**. The small button at the top right of the library opens the same picker.

## Finding a fitting

- **Search box.** Type a word such as "square bend", "boot" or "takeoff". It looks at the tile name, the family, the hover text and the other names shops use for the same fitting.
- **ALL, CUT-READY, EST, FAVS.** These filter the grid. CUT-READY hides the display-only fittings. EST shows only them. FAVS shows only your starred fittings.
- **Family buttons** down the left side: STRT (Straight and stock), TRANS (Transitions and offsets), ELBOW (Rect elbows), SQ2R (Square-to-round), TAPS (Taps and collars), BRANCH (Branches), ROUND, CAPS (Caps and panels), CURBS (Curbs and adapters), BOXES (Boxes and plenums), HOODS (Hoods and cowls), DAMPER (Dampers and specials), OVAL (Flat oval) and CUST (Custom). ALL shows every family. Hover a button for the full name.
- **S, M, L** change the tile size.

## Favorites

Click the star on a tile, or press {{key:F}} while a tile has the focus, to make it a favorite. With ALL selected and no search typed, your favorites show in a **FAVORITES** row at the top.

> Note: Favorites are kept in the browser that shows AlmostCAM. The hub's tab and Chrome each have their own list. See [Saving and opening jobs](help:cam-jobs-saving).

## EST tiles

A tile with an **EST** tag is display only: a pattern drawn for the estimate, not built for cutting yet. The preview is marked **EST — DISPLAY ONLY**. An item on an EST tile is priced on the Estimate tab but left out of the nest and the cut programs. When you press GENERATE JOB, a window lists how many items will not be cut and asks **GENERATE THE REST?**.

## The custom part tile

**Custom part (DXF)**, in the CUST family, cuts a part you drew. Press **LOAD DXF** in the property boxes and choose an ASCII .dxf file. The outline and the holes are read from it and kept on the item. Units, a mirror choice and a name for the label are set beside it. See [Every fitting AlmostCAM knows](help:cam-fitting-reference).

## Tips

- You can mix fittings in one job. Each item has its own fitting.
- Straight duct and Transition have their own pages: [Straight duct](help:cam-fitting-straight) and [Transition and Offset](help:cam-fitting-transition-offset).
- The engine names its fittings by type. [Every fitting AlmostCAM knows](help:cam-fitting-reference) lists them, with the names AlmostCAD and AlmostTakeoff use to send them in.
- If an item cannot be cut, a red notice over the preview says why. See [A fitting that will not generate](help:cam-troubleshoot-fitting).
