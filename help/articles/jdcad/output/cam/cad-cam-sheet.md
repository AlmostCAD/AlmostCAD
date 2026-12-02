---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.sheet]
keywords: [pdf, print, tool list, job sheet, operator sheet]
related: [cad-guide-cam-milling, cad-guide-cam-turning]
order: 25
---
# Setup Sheet

Setup Sheet prints a PDF for the person at the machine.

## How to use it
Click {{ui:MANUFACTURE > MILLING > ACTIONS > Setup Sheet}}, or right-click a setup in the browser and pick **Setup Sheet**. The toast says where the PDF was saved.

## What it has
Lengths on the sheet are inch decimals to 0.0001".

- The setup: the program, the post, the work offset, where the WCS sits, the material, the stock's and the part's size, the number of tools and operations, the cycle time (with the machine's tool change time for each change).
- A top view of the stock with the part's outline and the WCS's axes (a lathe: the bar and the turned profile).
- **TOOLS**: each tool's number, type, description, size, flutes, stickout and gauge length, holder and the operations that use it.
- **OPERATIONS**: each operation's tool, speed, feed, step, stock to leave and time, and the total.
