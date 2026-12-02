---
program: jductcam
area: Takeoff
kind: reference
commands: []
keywords: [takeoff tab, fitting list, job items, preview, property boxes, quick entry, enter advances, ctrl+d, layout, job table, undo]
related: [cam-fitting-library, cam-job-items, cam-preview-3d, cam-flat-patterns, cam-property-grid, cam-job-metadata]
order: 20
summary: The columns of the Takeoff tab, the quick entry bar, the job table and what each one is for.
---
# The Takeoff screen

The Takeoff tab is where you build the job. It has three columns, a quick entry bar over them and a job table underneath.

> Note: This is AlmostCAM's own Takeoff tab, the list of fittings you will cut. It is not AlmostTakeoff, which reads drawings. To bring a job in from drawings, see [Jobs from AlmostTakeoff and TAKEOFF](help:cam-job-from-takeoff).

## The columns

| Column | What is in it |
| --- | --- |
| Left | The [fitting library](help:cam-fitting-library), the [JOB ITEMS list](help:cam-job-items), and the **+ ADD**, **+ RUN…** and **DUPLICATE** buttons. |
| Middle | The [3D preview](help:cam-preview-3d) of the selected item with its controls on top, and below it the [flat patterns](help:cam-flat-patterns). |
| Right | The [property boxes](help:cam-property-grid): preset, dimensions, material, connectors, seam, job details, scope tags, and the COMPUTED box. |

Each column has a minimize button and a divider you can drag. **RESET LAYOUT** (next to HELP) puts them back. On a narrow window the library hides behind a **FITTINGS** button.

## The quick entry bar

The bar above the columns speeds up typing:

- **SET SIZE OF** the selected item: click a size chip (8×8, 10×8 and on up to 24×12), or type **W** and **D** and press **SET**.
- **NEW ITEMS COPY**: tick what a new item takes from the last one. **SIZE**, **SPEC** (gauge, seam and connectors) and **LOCATION** (system, phase and tag).
- **SYSTEM**, **Phase** and **Tag / AHU** for the selected item. The system list is SA, RA, EA, OA, GEX or blank.
- **+ RUN…** adds a straight run in full joints. See [The JOB ITEMS list](help:cam-job-items).

## The job table

The **JOB** bar at the bottom lists every item with its size, quantity, material, connectors, square feet, location, drawing, change order and dollars. Click a row to select the item. **DEL** removes it. The top of the table filters, sorts and sets the scope tags. See [Job details and scope tags](help:cam-job-metadata).

## How you work in it

1. Pick or add an item on the left.
2. Choose its fitting in the library.
3. Type its sizes and choices in the right-hand boxes, or on the preview itself.
4. Watch the flat patterns and the COMPUTED box change.

## Keyboard

- {{key:Enter}} moves from one right-hand box to the next. The list under JOB ITEMS says "ENTER ADVANCES · CTRL+D DUPLICATES · DELETE REMOVES".
- {{key:Ctrl+D}} copies the selected item, the same as DUPLICATE.
- {{key:Delete}} removes the selected row.
- {{key:Ctrl+Z}} undoes the last add, copy or delete while its message is showing. The message has an **UNDO** button too.

## Good to know

- You can type in the boxes on the preview (the three dimensions, Side A and Side B connectors and the seam). They are the same settings as the right-hand boxes.
- An item whose width, depth or length is zero or empty is left out of the nest, even though it still shows in the list.
- An item that shows an **EST** tag is a display-only fitting. It is priced on the Estimate tab but never nested or cut.
- Changing a size, quantity, construction, connector, lock, gauge or fitting clears any hand-made nest layout. See [Moving pieces on the sheet](help:cam-nest-manual-layout).
- With no items the tab shows **NO ITEMS** with two buttons: **LOAD SAMPLE JOB** and **+ STRAIGHT DUCT**.
