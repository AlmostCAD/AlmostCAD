---
program: takeoff
area: SEND
kind: guide
commands: [step-open, step-check, step-pick, step-takeoff, step-shop]
keywords: [step bar, steps, guided path, open set, check rows, pick sheets, send to, 3d takeoff, auto shop drawing, shop drawing, send anyway, rows left, which sheets, easier path]
related: [tk-guide-send, tk-guide-review, tk-next, tk-open, tk-to-jdcad, cad-guide-takeoff-open, cad-guide-shop-drawings-takeoff]
order: 90
---
# The step bar: from a drawing set to the 3D takeoff or the shop drawing

A bar of four steps sits under the ribbon buttons, always on screen. It takes you from opening a set to sending it on. A step lights up when the one before it is done. The current step is the blue button. A done step has a green dot.

| Step | What it does | Done when |
| --- | --- | --- |
| **1 Open Set** | Opens a drawing set (the same as **Open Drawing Set…**). Beside it: the set's name, or how far the reading has got while it reads. | A set is open and its reading is finished. |
| **2 Check Rows (12 left)** | Goes to the next row still to check, as [Next to Check](cmd:takeoff:next) does. The number is the rows still to check in every list. | No row is left to check. The step then shows **Done** and "All checked" under its button. The button stays there: pressing it says nothing is left to check. |
| **3 Pick Sheets** | Opens the **Pick Sheets** window: a box for each sheet with plan views, with its devices and runs. **Select All** and **Select None** help. Beside the step: for example "2 of 3 sheets". | At least one sheet is picked. A set starts with every sheet picked. The window will not close with none picked: "Pick at least one sheet". |
| **4 Send to:** | Two buttons: **3D Takeoff in AlmostCAD** and **Auto Shop Drawing**. | It is what the path is for, so it stays the current step once the three before it are done. |

## Rows still to check never block
Every button works as soon as what it needs is there. You can send with rows still to check. Beside step 4 it says, for example, "Send anyway: 12 rows still to check". Those rows go out as not yet checked, and the message after the send says how many.

Under each button the bar shows the step's state in words (**Done**, **Current** or **Not yet**) and a note. If a step cannot work, its button is dimmed, still reachable by keyboard, and the note under it says why (a screen reader reads it with the button): for example "Open a drawing set first", "No plan view was read in this set", or "Pick at least one sheet first". Pressing a dimmed button shows the same words.

## 3D Takeoff in AlmostCAD
Sends each picked sheet to AlmostCAD TAKEOFF, as [To AlmostCAD TAKEOFF](cmd:takeoff:to-jdcad) does, with no question about which sheet: the sheets you picked go. Each sheet is one takeoff.
- If a takeoff is open in AlmostCAD, it asks once: **New Design**, **Replace It** (Undo brings the other back) or **Cancel**. The sheets after the first open in a design of their own, with no New Design or Replace It question.
- If you cancel, the takeoff in AlmostCAD stays and AlmostTakeoff says the sheet was not opened.

## Auto Shop Drawing
Does the whole chain in one go. For each picked sheet AlmostCAD opens the takeoff in TAKEOFF, builds every item, and makes the shop drawing from it: 36 x 48 portrait sheets with the title strip along the bottom, at 1/4" = 1'-0", the takeoff's sheet under the plan, as many sheets as the job takes, numbered from SD-101 (or the numbers you used last in **New Shop Drawing**). The open, the build and the drawing are one step in AlmostCAD: **Undo** takes all of it back. AlmostCAD comes to the front on the DRAWING workspace.

A sheet with no duct run read from its plan has nothing to build, so no shop drawing is made for it. The message says so.

## Keyboard and Ctrl+K
Tab reaches each step's button, and Space or Enter presses it. Each button is a command, listed in {{key:Ctrl+K}} under STEPS, where AI control can also reach them: **Step 1: Open Set…**, **Step 2: Check Rows**, **Step 3: Pick Sheets…**, **Step 4: Send to 3D Takeoff in AlmostCAD** and **Step 4: Send to Auto Shop Drawing**.

The sheets you pick are kept with the review of the set.

> Tip: The ribbon's **To AlmostCAD TAKEOFF** and **To AlmostCAM** still work as before, and ask which sheet when there are several. See [Sending the takeoff](help:tk-guide-send).
