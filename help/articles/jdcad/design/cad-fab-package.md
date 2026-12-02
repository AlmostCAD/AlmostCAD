---
program: jdcad
area: DESIGN
kind: command
commands: [fab.package]
keywords: [job folder, shop package, release to shop, cut files, send to shop, plasma dxf, package, fab package]
related: [cad-fab-check, cad-bom, cad-export-step, cad-drawing-new]
order: 87
---
# Fab Package

Fab Package makes one job folder for the shop with everything needed to build the design.

## How to use it
1. Click **Fab Package...** (open the menu under **EXPORT**). You can also click it in the Fab Check window.
2. Pick where the folder goes.
3. AlmostCAD makes a folder named "<Design> - Fab Package". It never writes over an older one. It makes "(2)" instead.

If Fab Check found errors, AlmostCAD asks "Make the package anyway?" You can pick **Make Package**, **Show Fab Check** or **Cancel**.

## What is in the folder
| Item | What it is |
| --- | --- |
| DXF | Plasma DXF files of every sheet metal part and plate. |
| Bill of Materials | A .csv and a .pdf. |
| Cut List | A .csv and a .pdf, when there are frame members or plates. |
| Drawings | The drawings as .pdf files. |
| The design | A .step file. |
| Duct Job | A .json job for AlmostCAM. |
| Fab Check | The report as a .pdf. |

## Tips
- Run [Fab Check](cmd:fab.check) first and fix what it finds.
- The web version downloads one zip instead of a folder.

## Where it is
{{ui:DESIGN › SOLID › EXPORT}} (open the menu under the group name)

{{show:fab.package}}
