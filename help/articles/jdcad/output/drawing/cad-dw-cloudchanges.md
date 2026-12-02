---
program: jdcad
area: DRAWING
kind: command
commands: [dw.cloudChanges]
keywords: [cloud changes, revision cloud, clouds, compare, changes since, what changed, delta, revise, revision]
related: [cad-dw-issueset, cad-dw-revcloud, cad-guide-shop-drawings-takeoff]
order: 271
---
# Cloud Changes

Clouds what changed on each sheet since it was last issued, with the next revision in each delta, so you can look the clouds over before you issue.

## How to use it
1. Issue the set once with [Issue Set](cmd:dw.issueSet).
2. Change the takeoff in TAKEOFF as the job changes.
3. Back in DRAWING, open the **REVISIONS** menu and click **Cloud Changes**.

## What it clouds
- A piece whose size, length, heights or fitting words changed. Its labels go inside the cloud with it.
- A piece added, and a piece taken out (clouded where it was).
- A piece that moved more than an inch: clouded where it was and where it is.
- An air device whose type, neck or airflow changed, or that came or went; a box's or unit's tag the same way.

Changes close together share one cloud. Each cloud sits on the duct plan, so it moves with the plan, and has a delta with the next revision's number.

## Running it again
It draws its clouds fresh each time. A cloud you moved or changed is yours and stays, and so do the clouds of revisions already issued. If nothing changed since the last issue, it says so.

## Good to know
- Double-click a cloud to change its revision or turn its delta off. Drag a cloud by its outline to move it. Click one and press Delete to take it off.
- Clouds print in the PDF and go on the REVISIONS layer of the sheet DXF.
- Each run is one step in Undo.

## Where it is
{{ui:DRAWING › DRAWING › REVISIONS}}, in the menu.

{{show:dw.cloudChanges}}
