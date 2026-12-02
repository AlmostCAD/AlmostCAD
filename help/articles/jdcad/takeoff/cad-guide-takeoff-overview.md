---
program: jdcad
area: TAKEOFF
kind: guide
commands: []
keywords: [takeoff workspace, what is takeoff, takeoff tab, ribbon, workflow, overview, start here, tin knocker, from drawing to cam]
related: [cad-guide-takeoff-open, cad-guide-takeoff-build, cad-guide-takeoff-checks, cad-guide-takeoff-pick, cad-guide-takeoff-send, tk-getting-started, suite-getting-started]
order: 1
---
# TAKEOFF at a glance

The TAKEOFF workspace takes a takeoff from AlmostTakeoff and builds it in 3D over its drawing. It checks the duct, lets you fix what the engine got wrong, and sends the fittings to AlmostCAM.

## The job in order
1. In AlmostTakeoff, read the drawing set and review it. Then click **To AlmostCAD TAKEOFF**. See [Getting started with AlmostTakeoff](help:tk-getting-started).
2. In TAKEOFF, the takeoff opens and starts to build. Open its sheet if it is not under it. See [Open a takeoff and its sheet](help:cad-guide-takeoff-open).
3. Let it build, or press **Build All**. See [Build the takeoff](help:cad-guide-takeoff-build).
4. Go through the problems with **Next Problem**. See [Find and fix problems](help:cad-guide-takeoff-checks).
5. Fix the duct: pick it, drag it, change it in PROPERTIES. See [Pick and drag](help:cad-guide-takeoff-pick).
6. Work out the heights. See [Heights](help:cad-guide-takeoff-heights).
7. Send it on: **Send to AlmostCAM**, **Save Takeoff…** or **Export Takeoff List…**. See [Send it on](help:cad-guide-takeoff-send).

## The tabs
| Tab | Groups | What is there |
| --- | --- | --- |
| SHEETS | TAKEOFF, SHEET | Open Takeoff, Remove Takeoff, Open Sheet, Line Up the Sheet |
| BUILD | ENGINE, SEND | Play, Step, Build All, Reset. Send to AlmostCAM, Export Takeoff List, Save Takeoff |
| MODIFY | EDIT, DUCT, HEIGHTS | Move, Rotate, Copy, Paste, Disconnect, Delete. Duct, Add Fitting, Flex, Split. Heights |
| CHECK | PROBLEMS, ENGINE | Check Now, Next Problem, Problem Tags. Engine Corrections |
| SETTINGS | STANDARDS, DISPLAY | Takeoff Standards. Sheet, Problem Tags, Takeoff Panel |

Extend, Add Branch, Add Accessory, Copy and Move and Properties are in the menus of their groups.

## What is on screen
- **The TAKEOFF panel**: the sheet and scale, how many items are built, the counts of problems, a list of everything taken off (All) or of what the checks found (Problems), and Play, Step and Go to Problem.
- **The browser**: the takeoff's name, its sheets (with an eye to show or hide), and the duct and devices by system. Each system has an eye too.
- **The PROPERTIES panel**: it opens when you pick something. See [The PROPERTIES panel](help:cad-guide-takeoff-properties).
- **The right-click list**: it starts with what can be done to what is picked. With nothing picked it offers Duct, Add Fitting and Flex.

## Keys
| Key | What it does |
| --- | --- |
| {{key:Space}} | Play or pause |
| {{key:→}} / {{key:←}} | Step forward or back one item |
| {{key:Home}} / {{key:End}} | Reset / Build All |
| {{key:Tab}} | With the pointer over a piece, steps up to the whole line |
| {{key:Ctrl}}+click | Adds to what is picked, or takes away |
| {{key:M}} / {{key:R}} / {{key:C}} | Move / Rotate / Copy and Move |
| {{key:D}} | Disconnect |
| {{key:E}} / {{key:F}} | Extend from a picked end / Flex from a picked diffuser |
| {{key:Delete}} | Delete |
| {{key:Ctrl+C}} / {{key:Ctrl+V}} | Copy / Paste duct lines |
| {{key:Esc}} | Stops the tool. If none, pauses the build, then lets go of what is picked |

## Tips
- Every edit is one step in Undo, so try things.
- The checks run by themselves while it builds and after every edit.
- Two more things worth knowing: [Disconnect, Delete and Flex Back](help:cad-guide-takeoff-disconnect-delete) and [Two systems joining](help:cad-guide-takeoff-two-systems).
