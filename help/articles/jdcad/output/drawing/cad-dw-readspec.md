---
program: jdcad
area: DRAWING
kind: command
commands: [dw.readSpec, takeoff.readSpec]
keywords: [read spec, read the spec, specification, spec book, project manual, division 23, 23 31 13, metal ducts, duct schedule, pressure class, seal class, leakage class, leak test, test pressure, gauge, lightest gauge, gauge table, flex length, flexible duct, hanger spacing, hangers, supports, volume damper, balancing damper, branch damper, construction table, scanned spec, ocr]
related: [cad-dw-ctable, cad-dw-check, cad-guide-shop-drawings-takeoff, cad-takeoff-standards, cad-guide-takeoff-hangers]
order: 261
---
# Read Spec

Reads the job's Division 23 duct spec and lists what a shop drawing carries: each duct system's pressure, seal and leakage classes, the leakage tests, the lightest gauge or a gauge by duct width, the longest flex, where volume dampers go and how far apart the hangers go. Each one shows with its page. You pick what to accept, and it goes into the takeoff's standards and the construction table.

It is a plain search of the spec's own words, on this PC. No AI reads the spec.

## How to use it
1. Open the design's takeoff in TAKEOFF, then open its shop drawing in DRAWING.
2. Open the **TABLES** menu and click **Read Spec**. The READ SPEC window opens and shows what the job holds from a spec so far.
3. Click **Open Spec PDF…** and pick the spec. It can be the duct sections alone (Metal Ducts, Air Duct Accessories, Flexible Ducts) or the whole project manual.
4. Click a row. Its page shows on the right with the words it was read from boxed in blue. Use **‹** and **›** to turn pages, and **−** and **+** to size the page.
5. Untick what you do not want. Use **Goes to** to pick another row of the construction table for it, or **Leave out**.
6. Check **The construction table after Accept** and the note under it. You can type over the note.
7. Click **Accept**. The button shows how many things will change.

## What it reads
| Finding | Where it goes |
| --- | --- |
| A system's pressure class, seal class and leakage classes (rectangular, round, flat oval) | That system's row of the construction table |
| A seal or leakage class for all duct, or by pressure class ("Seal Class A over 2-inch wg, B for the rest") | Each row, by its pressure class |
| The leakage tests: what is tested, how much of it and at what pressure | The test pressure of each row it tests, and the note under the table |
| The lightest gauge for any duct, or a gauge by duct width | The job's standards: the Shop Drawing Check uses it |
| The longest flexible duct | The job's standards: TAKEOFF's flex check uses it |
| Volume dampers in every runout, or at every branch take-off | The job's standards: the Shop Drawing Check uses it |
| The hanger spacing ("supported at intervals not exceeding 8 feet"), with round duct's own when the spec gives one | The job's standards: [Lay Out Hangers](cmd:takeoff.layoutHangers) uses it where it is tighter than your shop's |

It reads the sections numbered 23 (or 15, the 1995 numbers). It skips sections about piping, valves, gauges and meters, and controls. A PDF with no section numbers is read whole.

It reads specs written label by label ("Pressure Class: Positive 2-inch wg", "Minimum SMACNA Seal Class: A"), in a list of classes, in sentences, or in a table with PRESSURE and SEAL or LEAKAGE columns.

## How it decides where each goes
- **Supply** goes to the row upstream or downstream of the VAV boxes, by the spec's words: "connected to variable-air-volume air-handling units" or "upstream of terminal units" goes upstream, and "downstream of terminal units" goes downstream.
- Return, exhaust, outside air and transfer go to their rows.
- A system the takeoff has no row for is left out, and the row says why. So is a class for one kind of duct only, such as kitchen hood exhaust or duct in mechanical rooms. Pick a row for it in **Goes to** if it belongs in one.
- Two findings that give one cell different values are both unticked, marked "pick one". Tick the one that fits this job.
- A row's own finding wins over one for every row.
- A pressure the spec gives with no sign takes the system's own sign: return, exhaust and outside air are negative.

## The rows' words
- **The job has this already**: the job and the table hold this value already.
- **Left out**: it goes nowhere until you pick a row for it in **Goes to**.
- **Read by OCR**: the page was a scan, read by OCR. Check the value against the page.

**Found, not read** lists the spec's words that name these things but could not be read into a value. Check them yourself.

## What Accept does
- The values go into the takeoff's standards. They are kept with the design and in its takeoff file.
- Every construction table on the drawings gets the cells it changes. A cell no finding sets is left as it is.
- A construction table you place later comes filled from these values, with the note under it.
- The [Shop Drawing Check](cmd:dw.check) checks gauges against the spec's lightest gauge and gauge table. With the damper rule, it lists a runout or a branch with no volume damper, with a fix for each.
- TAKEOFF's check of flex lengths uses the spec's longest flex instead of the one in Takeoff Standards.
- [Lay Out Hangers](cmd:takeoff.layoutHangers) hangs the duct at the spec's spacing where it is tighter than your shop's. The hanger schedule then says the spacing is per the spec's section.
- Accept is one step in Undo.

To read a revised spec, open the new PDF. What the job already holds is unticked, so what changed stands out.

**The Job's Values** shows what the job holds from its spec so far, with the page each came from. Until you read a spec in this session, READ SPEC opens on this list. **Clear Them** takes the values out of the job. The construction tables keep what they show.

## Good to know
- A scanned page is read by OCR on this PC. A page OCR cannot read is listed, so you can look at it yourself.
- Claude, or another AI app, can read a spec with AI control. It opens the spec PDF it names, with no question asked. See [AI control: Claude driving AlmostCAD](help:suite-ai-control).

## Where it is
{{ui:DRAWING › DRAWING › TABLES}}, in the menu. Also in the DUCT tab's CHECK menu, and in TAKEOFF under SETTINGS › STANDARDS as Read Spec….

{{show:dw.readSpec}}
