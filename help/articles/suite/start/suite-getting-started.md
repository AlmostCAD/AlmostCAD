---
program: suite
area: Getting started
kind: start
keywords: [start here, overview, what is almostcad, which program, suite, formerly JDcad, JDuctCAM, JD Takeoff, JD PDF, workflow, drawing set to cut file]
related: [suite-hub, suite-ctrl-k, suite-shortcuts, suite-updates, suite-recovery, suite-preferences, suite-web-version, suite-ai-control, suite-glossary-overview, cad-getting-started, tk-getting-started, pdf-getting-started, vec-getting-started, cam-getting-started]
order: 1
---
# Getting started with the suite

AlmostCAD is five programs in one window: a CAD program, a takeoff reader, a PDF markup program, a vector drawing program and the duct cutting program. This page says what each one is for, how they hand work to each other, and where to go next.

## The five programs

| Program | What it is for |
| --- | --- |
| **AlmostCAD** | 3D design, sheet metal, steel frames, duct fittings and shop drawings. It has the workspaces DESIGN, RENDER, SIMULATION, DRAWING, SHOP, TAKEOFF and BUILDING. |
| **AlmostCAM** | Duct flat patterns, coil nesting and G-code for the plasma table. It runs on your PC as its own engine. Formerly JDuctCAM. |
| **AlmostTakeoff** | Reads an HVAC drawing set (a PDF) and turns it into a takeoff you can check. Formerly JD Takeoff. |
| **AlmostPDF** | Views, marks up and measures drawing sets. Forms and signatures too. Formerly JD PDF. |
| **AlmostVector** | Draws flat parts and exports DXF with true arcs for the plasma table. |

AlmostCAD itself was called JDcad before. Your old `.jdcad` files still open.

## The window

All five programs open as tabs in one window. After the loading screen you see **Home**, where you pick a program. See [Home, tabs and opening files](help:suite-hub).

Press {{key:Ctrl+K}} anywhere to search for a command, switch programs or open a recent file: [Ctrl+K command search](help:suite-ctrl-k).

## How the programs work together

Most jobs run one of two ways.

**From a drawing set to the shop**
1. Open the mechanical drawing set (a PDF) in **AlmostPDF** to look through it and mark it up.
2. Open the same set in **AlmostTakeoff**. It reads the sheets, and you check what it is not sure about.
3. From AlmostTakeoff, press **To AlmostCAD TAKEOFF**. AlmostCAD's TAKEOFF workspace builds the takeoff in 3D over the plan sheet, so you can check connections, the ceiling and clashes, and fix what the reader got wrong.
4. From TAKEOFF, **Send to AlmostCAM**. AlmostCAM makes the flat patterns, nests them on the sheet and writes the G-code.

You can also skip step 3: AlmostTakeoff has **To AlmostCAM** to hand a job straight over, and **Export CSV…** for a list.

**From a design to the shop**
1. Design the part in **AlmostCAD**: sketch, solid, sheet metal, steel or duct fittings.
2. Make shop drawings in the DRAWING workspace.
3. Check how the shop will make it in the SHOP workspace, with your own machines.
4. For duct, send the fittings to **AlmostCAM** for flat patterns, the nest and the cut program.

> Note: The web version has AlmostCAD, AlmostTakeoff and AlmostPDF but not AlmostCAM or AlmostVector. See [The web version](help:suite-web-version).

## Where to go next

- New to a program? Start with its own page: [AlmostCAD](help:cad-getting-started), [AlmostTakeoff](help:tk-getting-started), [AlmostPDF](help:pdf-getting-started), [AlmostVector](help:vec-getting-started), [AlmostCAM](help:cam-getting-started).
- Look up a key: [Keyboard shortcuts](help:suite-shortcuts).
- Look up a shop or CAD word: [The glossary](help:suite-glossary-overview).
- Set things up your way: [Preferences](help:suite-preferences).
- Something went wrong: [Recovery copies](help:suite-recovery), or the Troubleshooting section of this Help.
- Let Claude run AlmostCAD for you: [AI control](help:suite-ai-control).
- Keeping up to date: [Updates](help:suite-updates).
