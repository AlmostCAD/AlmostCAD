---
program: jductcam
area: Takeoff
kind: guide
commands: []
keywords: [job items, add item, duplicate, delete item, remove, item id, a-01, line item, piece number, run, straight run, undo, error line]
related: [cam-takeoff-screen, cam-property-grid, cam-job-metadata, cam-fitting-library]
order: 22
summary: Add, copy, select, remove and undo the items of a job, and add a whole run at once.
---
# The JOB ITEMS list

Below the fitting library is the **JOB ITEMS (n)** list. Each row is one line of the job: one fitting at one size, with a quantity. A hint under the title reads ENTER ADVANCES · CTRL+D DUPLICATES · DELETE REMOVES.

## What a row shows

- The item id, such as A-01.
- The size: width × depth × length. A Transition shows both ends: "20×12 → 16×10 × 48".
- ×quantity.
- A line of settings: the fitting (if it is not Straight duct), the gauge, the connectors and the lock.
- A small picture of the flat pattern.
- A red or amber line if the item cannot be cut, with the reason.
- A ✕ button. Its hover text is "Remove" and the item id.

The selected row is the item you are editing. Click a row to select it, or walk the list with the arrow keys.

## Steps: add an item

1. Press **+ ADD**. The **CHOOSE A FITTING** picker opens.
2. Pick a fitting. The new item starts from the last one, with the next id (A-02, A-03...) and the piece number raised by one.
3. Change the size or anything else.

## Steps: copy an item

1. Select the item.
2. Press **DUPLICATE** (the button names the item, such as DUPLICATE A-01) or {{key:Ctrl+D}}.

You get an exact copy with the next id and the next piece number.

## Steps: add a run of duct

1. Press **+ RUN…**. The window **ADD A STRAIGHT RUN** opens.
2. Fill in **WIDTH**, **DEPTH** and **TOTAL RUN** in feet and inches, such as 32' 6.
3. Check **JOINT LENGTH**. It starts at 59.
4. Press **ADD RUN**.

The full joints go in as one line item. The odd piece that finishes the run goes in as its own item. A stub under 1" is dropped. Gauge, material, connectors and seam copy from the last item.

## Steps: remove an item

1. Click the ✕ on its row, or select the row and press {{key:Delete}}.
2. A toast appears with **UNDO**. Press it to bring the item back. {{key:Ctrl+Z}} works too.

## Tips

- Build the first item the way most of the job goes (gauge, connectors, lock), then add items by copying. You only change what differs.
- Setting a preset on one item does not change the others. See [Specification presets](help:cam-presets).
- Adding or removing an item clears a hand-made nest layout. See [Moving pieces on the sheet](help:cam-nest-manual-layout).
- The ITEMS total in the job bar counts every row, including a row with a zero size that will not be cut.
- An empty job shows "No items — click a fitting above to add the first one."
