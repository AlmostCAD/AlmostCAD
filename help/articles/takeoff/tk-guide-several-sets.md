---
program: takeoff
area: SETS
kind: guide
commands: [open, close-set, next-set, prev-set]
keywords: [several sets, tabs, multiple drawing sets, two sets, switch sets, background read, open sets, recover sets]
related: [tk-open, tk-close-set, tk-next-set, tk-prev-set, tk-guide-send]
order: 14
---
# Working with several sets

AlmostTakeoff keeps any number of drawing sets open at once, a tab each, in a bar under the ribbon. The bar shows once a set is open. On the start screen there is none.

## Open more than one
Each of these adds a tab: **Open Drawing Set…** ({{key:Ctrl+O}}), the **+** at the end of the bar, a drop on the page (every file dropped opens), a set on Home or in the Ctrl+K list, and a set an AI app opens. On the start screen, where there is no bar yet, a set under **Recent** opens too. After a crash each set that was open comes back as a tab.

A set that is open already is not read twice. Its tab comes up.

## What each set keeps
Each tab keeps its own result, review and undo, the sheet shown, zoom and place, the list, sort and picked row, layers, and its recovery copy. Switching never changes another set's review.

## Switch
Click a tab, or use {{key:Ctrl+PageDown}} (next) and {{key:Ctrl+PageUp}} (previous). The window title is the name of the set on show. Pointing at a tab shows the whole name and path.

## A read in the background
Open a second set while the first is being read: the first keeps reading. Its progress shows on its tab as a spinner and in its tooltip. When a set finishes in the background, a message names it.

## Closing
Your review is kept as you work, in each set. Closing a tab, or the AlmostTakeoff tab or window, asks nothing about review work. After a crash, each set comes back as a tab. Closing the last set returns to the start screen. See [Close Set](help:tk-close-set).

## What goes on from here
**To AlmostCAD**, **To AlmostCAM**, the CSV and the other exports use the set on show. AI control works on the set on show too; when an AI app opens a set it gets a tab of its own, and the AI can list the open sets.

## Where it is
{{ui:SETS}} · keys {{key:Ctrl+W}}, {{key:Ctrl+PageDown}}, {{key:Ctrl+PageUp}}
