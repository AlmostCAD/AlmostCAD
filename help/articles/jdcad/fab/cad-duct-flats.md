---
program: jdcad
area: DESIGN
kind: command
commands: [duct.flats]
keywords: [duct blanks, duct flat pattern, pattern, layout, duct dxf, notches, shop blanks]
related: [cad-guide-duct-fittings, cad-duct-list, cad-duct-startjd, cad-guide-flat-patterns]
order: 130
---
# Flat Patterns (AlmostCAM)

Flat Patterns (AlmostCAM) shows the shop blanks of a duct fitting, straight from AlmostCAM, so every notch and allowance is your shop standard.

## How to use it
1. Click a duct fitting in the model (a body or any face of it).
2. Click **Flat Patterns (AlmostCAM)**. With nothing selected it uses the fitting placed last. With no duct fittings you get "Select a duct fitting".
3. The **FLAT PATTERNS** window opens and asks AlmostCAM. It shows one card per piece: the piece name, a drawing with its bend lines, the size across, and the number of bend lines.
4. Click **Export DXF…** to save all the pieces in one DXF. Click **Refresh** after you change the fitting.

## What the window can say
- "AlmostCAM is not running on this PC." with a **Start AlmostCAM** button.
- "AlmostCAM <version> does not cut ... yet." The fitting isn't one this AlmostCAM can pattern.
- Warnings from AlmostCAM under the cards.

## The DXF
The pieces are laid out left to right, 1 in apart. Outlines go on OUTER_PROFILES, fold lines on BEND_UP, and each piece's name and size on TEXT. The same layer names as the sheet metal flat pattern. The default file name is the fitting's name plus "blanks".

## Tips
- AlmostCAD never works out these shapes itself. The pattern, notches, seam and connector allowances all come from AlmostCAM, so this is the way to see what the shop will really cut.
- It's also on the fitting's card, in the Duct Fittings window and on the right-click menu of a duct body.
- Not in the web version.

## Where it is
{{ui:DESIGN › DUCT › ALMOSTCAM}}

{{show:duct.flats}}
