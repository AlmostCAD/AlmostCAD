---
program: suite
area: Reference
kind: reference
keywords: [keyboard shortcuts, hotkeys, keys, key bindings, cheat sheet, shortcut list, ctrl, single key, mouse navigation, orbit, pan, zoom, fit, f6]
related: [suite-ctrl-k, suite-hub, suite-preferences, suite-getting-started, vec-keys]
order: 10
---
# Keyboard shortcuts

Every key of every program, one table per program. Single letters work when you are not typing in a box and do not hold Ctrl.

> Tip: You do not have to remember these. {{key:Ctrl+K}} finds any command by name and shows its key. See [Ctrl+K command search](help:suite-ctrl-k).

## The hub (every program)

| Key | What it does |
| --- | --- |
| {{key:Ctrl+Tab}} | Next tab. Home is first, then the tabs left to right, and it wraps around. |
| {{key:Ctrl+Shift+Tab}} | Previous tab. |
| {{key:Ctrl+K}} | Open the command search. Again closes it. |
| {{key:F12}} or {{key:Ctrl+Shift+I}} | Open or close the developer tools of the tab you are in. Support uses this. On an AlmostCAD drawing sheet, F12 is Dynamic Input instead, and Ctrl+Shift+I still opens them. |

Inside the command search:

| Key | What it does |
| --- | --- |
| {{key:Down}} / {{key:Up}}, or {{key:Tab}} / {{key:Shift+Tab}} | Move through the rows. |
| {{key:PgDn}} / {{key:PgUp}} | Move eight rows. |
| {{key:Ctrl+Home}} / {{key:Ctrl+End}} | First or last row. |
| {{key:Enter}} | Run the lit row. |
| {{key:Esc}} | Close. |

In the web version the browser keeps {{key:Ctrl+Tab}}, {{key:Ctrl+W}}, {{key:Ctrl+PageUp}} and {{key:Ctrl+PageDown}}. {{key:Ctrl+K}} works.

## AlmostCAD

### Everywhere in AlmostCAD

| Key | What it does |
| --- | --- |
| {{key:Ctrl+Shift+N}} | New Design |
| {{key:Ctrl+O}} | Open… |
| {{key:Ctrl+S}} | Save |
| {{key:Ctrl+Shift+S}} | Save As… |
| {{key:Ctrl+W}} | Close Tab: close the tab you see |
| {{key:Ctrl+PageDown}} / {{key:Ctrl+PageUp}} | Next Tab / Previous Tab: the next or previous tab |
| {{key:Ctrl+,}} | Preferences |
| {{key:Ctrl+Z}} | Undo. In a text box it undoes the box's own typing. |
| {{key:Ctrl+Y}} or {{key:Ctrl+Shift+Z}} | Redo |
| {{key:F6}} | Fit everything in view. A double-click of the mouse wheel does the same. |
| {{key:Esc}} | Cancel the command. If none, end the sketch tool. If none, clear the selection. |
| {{key:Enter}} | Finish the command you are in (like OK). With none running, repeat the last command. |
| {{key:Space}} | Repeat the last command. |
| {{key:Delete}} or {{key:Backspace}} | Delete what is picked. Inside a command it removes the last pick of the active selection box instead. In a sketch it deletes the picked sketch items. |
| {{key:S}} | The toolbox: search all AlmostCAD commands by name. Type a shop fitting number to open that duct fitting. |
| {{key:Ctrl+B}} | Compute All: work out every step of the timeline again and say how many are yellow or red (DESIGN; in a sketch it finishes the sketch first). |
| {{key:1}} / {{key:2}} / {{key:3}} | Selection mode: Window, Freeform, Paint (DESIGN and RENDER). |

### Mouse and view (the Standard scheme)

You can change the scheme in Preferences > General > Pan, Zoom, Orbit shortcuts.

| Action | What it does |
| --- | --- |
| Shift + middle drag | Orbit |
| Middle drag | Pan |
| Wheel | Zoom toward the cursor |
| Ctrl + Shift + middle drag | Zoom |
| Right-click | Marking menu |

### Single-letter commands in DESIGN

| Key | Command |
| --- | --- |
| {{key:E}} | Extrude |
| {{key:H}} | Hole |
| {{key:Q}} | Press Pull |
| {{key:F}} | Fillet |
| {{key:M}} | Move/Copy (also in RENDER) |
| {{key:A}} | Appearance (also in RENDER) |
| {{key:I}} | Measure |
| {{key:V}} | Toggle Visibility of the picked bodies |

### Single-letter commands in a sketch

| Key | Command |
| --- | --- |
| {{key:L}} | Line |
| {{key:R}} | 2-Point Rectangle |
| {{key:C}} | Center Diameter Circle |
| {{key:D}} | Sketch Dimension |
| {{key:T}} | Trim |
| {{key:O}} | Offset |
| {{key:P}} | Project |
| {{key:M}} | Move/Copy (the sketch objects picked) |
| {{key:X}} | Normal / Construction |
| {{key:0}} to {{key:9}}, {{key:.}}, {{key:-}} | While a sketch tool shows its measurement boxes, the first digit you type goes into them. {{key:Tab}} moves between the boxes. |

### DRAWING

| Key | Command |
| --- | --- |
| {{key:P}} | Projected View |
| {{key:D}} | Dimension |
| {{key:T}} | Text |
| {{key:L}} | Leader |
| {{key:B}} | Balloon |
| {{key:F6}} | Fit the sheet |
| {{key:Arrow keys}} | Nudge the picked items 1/16 in. With {{key:Shift}}, 1/4 in. |
| {{key:Delete}} | Delete the picked items |
| {{key:Esc}} | Cancel the tool, or clear the selection |
| {{key:F3}} | Object snaps off and on |
| {{key:F7}} / {{key:F9}} | The grid, and the pointer on the grid |
| {{key:F8}} / {{key:F10}} | ORTHO, and POLAR tracking |
| {{key:F11}} / {{key:F12}} | Object snap tracking, and Dynamic Input |
| {{key:Tab}} | Over things on top of each other: light the next one (a click picks it). In a drafting tool: the next snap under the pointer. |
| {{key:S}} and a letter | In a drafting tool: the next click snaps to one thing only (SE endpoint, SM midpoint, SI intersection, SC center, SP perpendicular, ST tangent, SN nearest, SQ quadrant, SX points; SO no snap, SS all again) |

### SHOP

| Key | What it does |
| --- | --- |
| {{key:Space}} | Play or pause the toolpath or the job flow |
| {{key:Right}} / {{key:Left}} | Next or previous step of a loaded program |
| {{key:Home}} / {{key:End}} | First or last step |
| {{key:R}} | Turn the picked machine a quarter turn. {{key:Shift+R}} turns it back. |
| {{key:Delete}} or {{key:Backspace}} | Remove the picked machine |
| {{key:Esc}} | Stop the flow or simulation, or clear the pick |

### TAKEOFF

| Key | What it does |
| --- | --- |
| {{key:Space}} | Play or pause the build |
| {{key:Right}} / {{key:Left}} | Step to the next item, or back |
| {{key:Home}} | Reset to nothing built |
| {{key:End}} | Build All |
| {{key:Tab}} | While pointing at a duct, step what a click would pick: the piece, then the whole line. {{key:Shift+Tab}} steps the other way. |
| {{key:M}} | Move what is picked |
| {{key:R}} | Rotate what is picked |
| {{key:C}} | Copy and move the picked duct lines |
| {{key:E}} | Extend from the picked end |
| {{key:F}} | Flex (with one diffuser or grille picked) |
| {{key:D}} | Disconnect |
| {{key:Delete}} or {{key:Backspace}} | Delete what is picked |
| {{key:Ctrl+C}} / {{key:Ctrl+V}} | Copy the picked duct lines, and paste them where the pointer is |
| {{key:Esc}} | End the tool, stop playing, or clear what is picked |

## AlmostTakeoff

| Key | What it does |
| --- | --- |
| {{key:Ctrl+O}} | Open Drawing Set… |
| {{key:Ctrl+W}} | Close Set |
| {{key:Ctrl+PageDown}} / {{key:Ctrl+PageUp}} | Next Set / Previous Set |
| {{key:N}} | Next to Check |
| {{key:Shift+N}} | Back to the previous one to check |
| {{key:A}} | Accept the row |
| {{key:F2}} | Edit… the row |
| {{key:Down}} / {{key:Up}} | Next or previous row |
| {{key:Home}} / {{key:End}} | First or last row |
| {{key:Enter}} | Zoom the sheet to the row |
| {{key:Esc}} | Clear the row. While it is busy and shows **Stop**, Esc stops it. |
| {{key:F6}} | Fit the sheet |
| {{key:Space}} (hold) | Drag to pan the sheet |

On the sheet, the wheel zooms toward the cursor, the middle button pans, and a double middle-click fits the sheet.

## AlmostPDF

### File and edit

| Key | What it does |
| --- | --- |
| {{key:Ctrl+O}} | Open… |
| {{key:Ctrl+N}} | New Blank PDF… |
| {{key:Ctrl+S}} | Save |
| {{key:Ctrl+Shift+S}} | Save As… |
| {{key:Ctrl+P}} | Print… |
| {{key:Ctrl+W}} | Close |
| {{key:Ctrl+Z}} | Undo |
| {{key:Ctrl+Y}} or {{key:Ctrl+Shift+Z}} | Redo |
| {{key:Ctrl+C}} / {{key:Ctrl+X}} / {{key:Ctrl+V}} | Copy, Cut, Paste |
| {{key:Ctrl+D}} | Duplicate |
| {{key:Ctrl+A}} | Select All on Page |
| {{key:Delete}} or {{key:Backspace}} | Delete the picked markups |
| {{key:Arrow keys}} | Nudge the picked markups. With {{key:Shift}}, ten times as far. |

While you type in a box, only {{key:Ctrl+S}}, {{key:Ctrl+O}}, {{key:Ctrl+P}}, {{key:Ctrl+W}} and {{key:Ctrl+Shift+S}} still act. In AlmostVector, {{key:Ctrl+N}}, {{key:Ctrl+PgDn}}, {{key:Ctrl+PgUp}} and {{key:Ctrl+,}} act in a box too.

### Tools (MARKUP and MEASURE)

| Key | Tool |
| --- | --- |
| {{key:V}} | Select |
| {{key:H}} | Hand |
| {{key:Z}} | Zoom Window |
| {{key:Shift+T}} | Select Text |
| {{key:P}} | Pen |
| {{key:I}} | Highlighter |
| {{key:Shift+I}} | Highlight Text |
| {{key:Shift+E}} | Eraser |
| {{key:L}} | Line |
| {{key:A}} | Arrow |
| {{key:Shift+L}} | Polyline |
| {{key:R}} | Rectangle |
| {{key:E}} | Ellipse |
| {{key:G}} | Polygon |
| {{key:C}} | Cloud |
| {{key:Shift+C}} | Cloud with Note |
| {{key:D}} | Dimension |
| {{key:T}} | Text Box |
| {{key:Q}} | Callout |
| {{key:N}} | Note |
| {{key:S}} | Stamp |
| {{key:Shift+S}} | Signature |
| {{key:Shift+G}} | Snapshot |
| {{key:M}} | Length |
| {{key:Shift+M}} | Polylength |
| {{key:Shift+A}} | Area |
| {{key:K}} | Count |

While you draw:
- {{key:Esc}} cancels the markup you are drawing. With no markup under way, it goes back to Select.
- {{key:Enter}} finishes a Polyline, Polygon, Cloud, Polylength or Area. In Count, Enter or Esc starts a new count. In Crop, Enter applies the crop.
- {{key:Backspace}} takes back the last point.

### Pages and view

| Key | What it does |
| --- | --- |
| {{key:Home}} / {{key:End}} | First page / last page |
| {{key:PgUp}} / {{key:PgDn}} | Previous page / next page |
| {{key:Ctrl+]}} / {{key:Ctrl+[}} | Rotate right / rotate left |
| {{key:Ctrl+0}} | Fit Page |
| {{key:Ctrl+2}} | Fit Width |
| {{key:Ctrl+1}} | Actual Size |
| {{key:Ctrl++}} / {{key:Ctrl+-}} | Zoom in / zoom out |
| {{key:F6}} | Fit Page |
| {{key:Ctrl+F}} | Find Text |
| {{key:Alt+Left}} | Previous View |
| {{key:Space}} (hold) | Drag to pan |

The mouse wheel zooms or scrolls, as you set in AlmostPDF's Preferences.

## AlmostVector

AlmostVector's keys are on their own page. See [AlmostVector keys](help:vec-keys).

## AlmostCAM

AlmostCAM's own keys are on its own page. See [AlmostCAM](help:cam-getting-started).
