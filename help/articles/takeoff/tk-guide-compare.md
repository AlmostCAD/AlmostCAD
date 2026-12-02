---
program: takeoff
area: READ
kind: guide
commands: [compare, changes-csv]
keywords: [addendum, revision, revised set, reissue, compare sets, what changed, changes, bulletin, asi, delta, compare drawings, new sheets, changed schedule, resized duct, added diffuser]
related: [tk-open, tk-guide-review, tk-guide-duct-runs, tk-guide-lists]
order: 13
---
# Compare a revised set with the earlier one

When an addendum or a revised set comes in, AlmostTakeoff can show what changed since the set your takeoff was made from: sheets, schedule rows, duct lines, VAV boxes and air devices. Each change is a row to check, outlined on the new sheet.

## Compare
1. Open the revised set with **Open Drawing Set…**.
2. Click {{ui:READ › Compare}} and pick the earlier set's PDF.
3. Wait while it reads the earlier set and compares the two. A note says how many things are new, gone, resized and changed.
4. The **Changes** list opens. It is also on the left under **Changes**, with the earlier file's name.

## What it finds
- **Sheets:** a sheet that is new, one that is no longer in the set, and a sheet whose title changed.
- **Schedules:** a row that is new, a row that is gone, and each cell that changed, such as `VAV-1: MAX CFM 1,000 → 1,100`. Schedules are matched by their title and kind, rows by their tag, and cells by their column's header.
- **Duct lines:** a line that is new or gone, a line with another size, a line 2 ft or more longer or shorter, and a line that moved over. Lines are matched by where they are drawn, not by their names, because the names can change when a line is added.
- **VAV boxes:** a box that is new, gone or moved.
- **Air devices:** a device that is new or gone, and one whose type or CFM changed.

## Work through the changes
1. Click a change. Its sheet in the revised set shows with the change outlined. A change on a sheet the earlier set only had has no sheet to show.
2. Bring the change into your takeoff, such as in AlmostCAD's TAKEOFF.
3. Click **Accept** (or press A). The change counts as done.
4. **Next Check** (N) goes through the changes left, with anything else to check.

A change cannot be edited or asked about: it is what the drawing says. To save the list, click {{ui:SEND › Changes}}. It saves a CSV with one line a change: what changed, where, and the details.

## Good to know
- **Read Again** keeps the comparison. Opening another set clears it.
- Both sets are read the same way, so a change in the list is a change in the drawings, not in the reading.
- Accepting a change is kept with the revised set's review, like your other checks.
