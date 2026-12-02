---
program: jdcad
area: DRAWING
kind: command
commands: [dw.tempMenu, dw.tempIsoCat, dw.tempHideCat, dw.tempIsoElem, dw.tempHideElem, dw.tempIsoSys, dw.tempHideSys, dw.tempHideBg, dw.tempReset]
keywords: [temporary hide, temporary isolate, hide isolate, sunglasses, hh, hi, hc, ic, hr, hide element, isolate element, hide category, isolate category, hide system, isolate system, hide background, hide architecture, reset temporary hide isolate, clear the view]
related: [cad-dw-thinlines, cad-dw-check, cad-guide-fix-duct-on-sheet]
order: 75
---
# Temporary Hide/Isolate

Hides or isolates what is picked on the sheet's duct plans while you work. Nothing is deleted, nothing is saved, and the PDF and DXF always have everything. It needs the design's takeoff open in TAKEOFF.

## How to use it
1. Pick duct, an air device, a box or a unit on the duct plan. Pick a duct label for the duct tags.
2. Click **Temporary Hide/Isolate** (the sunglasses) and choose what to do, or press its keys:

| Choice | Keys | What it does |
| --- | --- | --- |
| Isolate Category | IC | Shows only the categories of what is picked |
| Hide Category | HC | Hides the categories of what is picked |
| Isolate Element | HI | Shows only what is picked |
| Hide Element | HH | Hides what is picked |
| Isolate System | | Shows only the systems of what is picked (supply, return, exhaust and so on) |
| Hide System | | Hides the systems of what is picked |
| Hide Background | | Hides the architecture under the duct |
| Reset Temporary Hide/Isolate | HR | Shows everything again |

3. A cyan frame round the plan, with the words "Temporary Hide/Isolate", shows that something is hidden. The sunglasses stay lit.

## The categories
Ducts, Duct Fittings, Duct Accessories, Flex Ducts, Air Terminals, Mechanical Equipment, Duct Tags (the plan's labels) and Background (the architecture).

## Good to know
- Hides add up. An isolation replaces the one before it. What you hid stays hidden in an isolation.
- Hide Element on a whole duct line hides all of its pieces. With a duct label picked, Hide Element and Isolate Element work on that label.
- A hidden piece takes its labels with it. A piece you isolate keeps its labels. An isolation of categories leaves the tags out unless a label was picked too. With only a label picked, Isolate Category shows just the tags.
- An isolation hides the architecture. **Hide Background** needs nothing picked.
- What you hide can't be pointed at or picked, and is no longer picked. What you isolate stays picked.
- With nothing picked, or nothing with a system for the System choices, a message says what to pick. **Reset** is grey when nothing is hidden.
- Only the duct plans change. Other views and the drafting stay as they are.
- Each sheet keeps its own until you reset it or close AlmostCAD. It is not saved with the drawing.

## Where it is
{{ui:DRAWING › DUCT › VIEW}} · the sunglasses on the sheet's nav bar · the keys IC, HC, HI, HH, HR

{{show:dw.tempMenu}}
