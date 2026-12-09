---
program: takeoff
area: READ
kind: start
commands: []
keywords: [jd takeoff, start, begin, first time, drawing set, pdf set, mechanical drawings, estimate, quantities, what is takeoff]
related: [tk-guide-steps, tk-guide-several-sets, tk-guide-reading, tk-guide-review, tk-guide-send, tk-troubleshoot-reading, tk-open, suite-getting-started, suite-hub, cad-getting-started]
order: 1
---
# AlmostTakeoff: first steps

AlmostTakeoff (formerly JD Takeoff) reads an HVAC drawing set and turns it into a takeoff. You give it a PDF set. It reads the sheets, the schedules, the air devices and the duct runs. You look over what it was not sure of, then send the takeoff on.

It is a tab in the hub, beside AlmostCAD, AlmostCAM and AlmostPDF. See [The hub](help:suite-hub).

## The three steps
1. **READ**: open the drawing set. AlmostTakeoff reads every sheet.
2. **REVIEW**: go through the rows it marked "to check". Accept the right ones. Fix the wrong ones.
3. **SEND**: send the takeoff to AlmostCAD TAKEOFF, to AlmostCAM, or out as a CSV.

These are the three groups on the ribbon. Under the ribbon, a bar of four steps shows the way from opening a set to sending it: Open Set, Check Rows, Pick Sheets, Send to. See [The step bar](help:tk-guide-steps).

## Read your first set
1. Click the AlmostTakeoff tab.
2. Click **Open Drawing Set…**, or press {{key:Ctrl+O}}. Or drop a PDF on the page. Sets you opened before are under **Recent**.
3. Pick the set, for example Sample Set.pdf.
4. Wait. A box shows how far it has got.
5. A message says what it found, for example: Read 12 sheets: 3 schedules, 2 plan views, 14 to check.

The set must be a PDF. Its text is read from the set's own fonts. Nothing is guessed.

## What you see
- **Left**: the sheets of the set, each with a dot. Under them is what was found: the schedules, the plans' air devices, duct runs, dampers and access panels, VAV boxes, rooms and legend symbols.
- **Center**: the sheet. A row you pick is outlined on it.
- **Right**: the list you picked, one row for each thing found. Rows marked **!** need a look. A card under the list shows everything read for the picked row.
- **Bottom**: the status bar says how much of the sheet was read and how many rows are left to check.

## Go through what needs a look
1. Press {{key:N}} for **Next to Check**. It picks the next row marked "to check" and shows it on its sheet.
2. If it is right, press {{key:A}} to **Accept**.
3. If it is wrong, press {{key:F2}} to **Edit** it.
4. Repeat until a message says "Nothing left to check: every row was read right or checked".

Your answers are kept for this drawing set as you go.

## Send it on
Click **To AlmostCAD TAKEOFF** to build the duct in AlmostCAD. See [Sending the takeoff](help:tk-guide-send).

## Where to read more
- [Reading a drawing set](help:tk-guide-reading)
- [The review screen](help:tk-guide-review)
- [When a set will not read](help:tk-troubleshoot-reading)
