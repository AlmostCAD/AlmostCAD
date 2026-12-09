---
program: takeoff
area: REVIEW
kind: guide
commands: []
keywords: [RTU-1,2, two units one row, list schedule, pressurization, ppu, airflow, item no, long dash, round diffuser, x in a circle, duct mounted diffuser, duct mounted register, sidewall register, register on a duct, side of the duct, schedule, diffuser schedule, vav schedule, air devices, cfm, tag, type letter, room, rooms, dampers, fire damper, smoke damper, fire smoke damper, motorized damper, volume damper, access panel, marks, equipment schedule, fans, rooftop units, schedule picture, schedule sections, oval tag, cfm label, typical of, lay-in, existing devices, renovation, lighter line weight, rebalance]
related: [tk-guide-review, tk-edit, tk-guide-duct-runs, tk-guide-legend, tk-guide-ocr]
order: 40
---
# Schedules, rooms, devices and VAV boxes

Each list under **Found on the schedules** and **Found on the plans** is one table on the right. Click a list name to show it.

## Schedules
Every schedule the engine found is a list of its own, named by its kind: Diffusers / grilles, VAV boxes, Fans, Rooftop units, Fan coils, Unit ventilators, Duct coils / heaters, Heaters or Split systems. A schedule it does not know is named by its title, and is kept only when its title says SCHEDULE. When there are two of a kind, the sheet is added: "VAV boxes · M-601".

The table shows the tag and the main columns. The row's card shows every cell. Pick a row and the schedule's table is outlined on the sheet, with the row marked.

A row is marked ! when a cell failed the engine's checks, for example a CFM that is not a number. The card says which cell.

These schedules are read too:
- **A schedule printed as a picture.** Some schedules print their lines as a picture, with the words on top as text. A spreadsheet pasted into a drawing can print this way. On a schedule sheet, a legend sheet, or a sheet with a schedule's title on it, the lines are read from the picture. Then the schedule reads like any other. A scanned schedule reads the same way, its words by OCR.
- **A schedule in sections.** Some schedules put one row of column names at the top, then a box for each section under it. The sections are such as SUPPLY AIR DEVICE, RETURN AIR DEVICE and EXHAUST AIR DEVICE. A box right under the one above, with the same columns, is read with the column names at the top. The section's name is added to the title, for example AIR DEVICE SCHEDULE - RETURN AIR DEVICE.
- **A table with no column names** is read only when it has a title and at least three rows. A title written inside the box counts as a row. One line in a box is not a schedule.
- **Units numbered 1, 2, 3.** A rooftop unit or fan coil schedule that numbers its rows gives its units their letters: row 3 of the fan coil schedule is FCU-3, as the plans tag it. A unit's CFM goes with it to AlmostCAD. A unit ventilator's number, such as 1.01, stays as written.
- **One row for several units.** A row tagged for several units alike, such as RTU-3,4, gives a row to each: RTU-3 and RTU-4, with the same values. The card says "One row for RTU-3,4: read as RTU-3 and RTU-4".
- **A column's name drawn on down into the first row.** When the line under the first column's name stops short, so that ITEM NO. and the first unit's tag share one box, the box is split there and the unit is read.
- **A schedule written as a list.** Some schedules give each unit a column, with what is said about it down the first column: EQUIPMENT TAG NUMBER, AREA SERVED, TOTAL CFM and so on. It is read as one row for each unit, with the first column's words as its columns. Its title must say SCHEDULE, and it needs five rows or more, one of them naming the unit (TAG, MARK, ITEM NO. or EQUIPMENT TAG NUMBER). A word written under two headings, such as EFFICIENCY under PREFILTER and under FINAL FILTER, is told apart: PREFILTER / EFFICIENCY.
- **A pressurization unit's schedule** (POSITIVE PRESSURIZATION) is an air unit's: it is listed with the Rooftop units, as an air handler's is. A unit's air written as CFM under a group's name, such as CFM under FAN DATA, or as AIRFLOW, is its supply CFM.
- **A long dash in a tag**, such as GS—DW, is read as a dash: GS-DW.
- **A tag OCR misread.** On a scanned schedule, a row full of values whose tag did not read (11 read as 1", SS-1 read as SS—) is kept. Its tag is taken from the rows' order, and its card says so. Check it. A unit's tag in a schedule's cell that OCR was not sure of, such as EF-12, is kept too, marked for a look.

When an air device schedule has no service column, a word in its title or section gives the devices their system, such as RETURN.

Edit a row to change any cell. Edits are checked, so a text typed into a number cell is refused.

The Diffusers / grilles schedule is counted in **types** (the letters on the air device schedule). The type letters set each device's system and neck size.

## Air devices
Every diffuser and grille counted on the plans. Columns: Tag, Type, CFM, Room, VAV and Sheet.

### How they are found
A device is found by its symbol, drawn at the face size on the air device schedule, and by its tag. A round device is found by an X in a ring of its face size, such as a duct mounted diffuser drawn as a small ring with an X in it inside a dashed ring of its face. A round duct turning down is drawn the same way at its own size, smaller than a face, and is not counted.

A round device is also found as a ring with no X, when its face is a ring with its neck as a second ring inside it. This is looked for only where the air device schedule gives a round face, or a round neck and no round face. One ring alone is a duct or a riser, not a device. A face is round when the schedule writes it with a diameter mark, such as 27"Ø, 27" DIA or 27" ROUND. A type with a square face on the schedule is also taken as round when most of its devices are found as rings.

A round device goes to AlmostCAD round. In TAKEOFF it is a round disc on a round neck, the material list reads it as, for example, 24Ø 12Ø neck, and the shop drawing's plan draws it as a ring. A diffuser has its neck ring inside it and an X across it. A grille has one diagonal. A square type beside it stays square. A register or grille on a duct's side, such as an open ceiling's duct mounted register, is found by a small box against one of the duct's walls, inside the duct or outside it, as long as the register's neck or face is wide on the schedule. It is counted only when a tag reaches it, and it goes to AlmostCAD on its duct, standing on the side it is drawn on. These tags are read:
- A type letter in a diamond, with the CFM beside it.
- A type over a short line over the CFM, for example K2-2 over 185. A thin line often runs from the tag to the device.
- A type in an oval with the CFM under it, for example S5 over 230.
- A CFM alone beside the device, for example 135 over CFM, or 615 CFM on one line. When a face size and a type from the schedule are written over it, such as 18X14 SR, the device takes that type.

"TYP 5", "TYP. OF 5" or "TYPICAL OF 4" beside a tag counts that many devices: the ones drawn like it, each within 22 ft of another one already found, so a row of them down a corridor counts. When only some are found, only those count, and the takeoff you send notes that the others are typical of it elsewhere. When none are found, that many are counted where the tag's line ends, or at the tag.

A CFM written under a unit's tag, such as EF-6 or VU-7 (E), is the unit's, not a device's. So is a CFM under an open-ended duct (OED).

### Existing devices on a renovation
A renovation sheet often draws the existing air devices in a lighter line weight than the new ones, with only a CFM to balance them to. When the new devices have type letters and are drawn heavier, these are left out as existing:
- A device with no type, drawn only in the lighter weight.
- A CFM with no device found and no line, when every line within 2 ft of it is in the lighter weight. A sidewall register's CFM on an existing duct is one.

They are listed under **Air devices** marked Left out, with the reason. Pick one and click **Accept** to put it in the takeoff after all. The takeoff you send says how many were left out, for example "12 air devices drawn in a lighter pen than the new ones (no type on the plan) left out: existing, not new work." A sheet that draws every device in one weight leaves none out.

Some devices are counted but marked ! for a look:
- "counted from its tag: the symbol was not found". The device is put where the tag's line ends, or at the tag.
- "no type on the plan: its cfm label only". Set its **Type** from the schedule.
- "type X4-1 is not on the air device schedule". A type in a tag over a line or in an oval still counts when the schedule does not list it. It must be written like the types the schedule does list.

When the air device schedule gives no face sizes, the usual lay-in sizes are looked for instead: 24x24, 24x12 and 12x12. A symbol of those sizes counts only when a tag's line ends on it, or a tag or a CFM is close by. A damper's box on a duct can be drawn the same size.

Edit a device to change:
- **Type**: the letter in its tag. It must be on the set's air device schedule, or the message lists the letters that are.
- **CFM**
- **Room**
- **VAV box**: the box it is fed from. This is for supply only.

A device is marked ! when the engine was not sure. The reason can be "no CFM was read for it" or "the reading needs a look".

## VAV boxes
Boxes counted on the plans. Columns: Tag, Max CFM, Min, Inlet and Sheet. Edit **Max CFM**, **Min CFM** and **Inlet** (a round inlet in inches).

A box is marked ! when "its tag is on no VAV schedule".

## Rooms
Room numbers and names read from the room tags: a name over its number, in capitals or not (OFFICE over 101, Room over 31). A room's code under its name counts as its number (PEN B3 over B3). An equipment tag over its cfm (VAV-7 over 835), a cfm label (2750 CFM) or the end of a note's sentence is no room. Edit **Number** and **Name**.

## Dampers and access panels
Marks on the ducts: a fire damper (FD), a smoke damper (SD), a combination fire / smoke damper (FSD or FS), a volume damper (VD), a backdraft damper (BDD), a motorized damper (MOD or MD), an access panel (AP), and a duct coil or heater by its tag (HC-1, EDH-1). Columns: Mark, What, Run, Duct and Sheet.

A smoke or combination damper is drawn as a fire damper is: the word beside its triangle says which. A motorized damper has no symbol of its own, so its word puts it on the duct nearest it, marked ! for a look. A duct coil's or heater's tag does the same.

The engine finds them by the symbol and by the word beside it. When the symbol and the word agree, the mark is read. When only the word or only the symbol is found, the mark is usually marked ! for a look. Accept it, or open Edit and tick **Leave it out of the takeoff** if it is not there. A mark has no values to change.

## Tips
- Rows that use a word OCR was not sure of are marked ! too. The reason starts with "read by OCR". See [OCR on scanned sheets](help:tk-guide-ocr).
- A column head click sorts. A length sorts by its inches and a size by its area.
- Left-out rows are not counted and not sent.
