---
program: jdcad
kind: guide
commands: [file.versions]
keywords: [versions, version history, milestone, promote, versions folder, older version, prune, keep versions, revision]
related: [cad-file-versions, cad-file-save, cad-guide-files-recovery]
order: 3
---
# Versions and milestones

Every time you save a design, AlmostCAD keeps the version that Save replaces. The design file always holds the latest version. The older ones go in a versions folder on your own drive, numbered v1, v2, v3 and on. Nothing goes to the cloud.

## What a version keeps
- The design as it was saved.
- The date and time, and who saved it (the Windows user name).
- A description, if you gave one.
- A small picture of the model (when the design was on screen in DESIGN or RENDER as it was saved).

A design saved before versions were kept becomes v1 at its next Save, dated by the file.

## Where the versions are
By default they go in a hidden folder beside the design, named after it: Bracket.ac3d keeps its versions in "Bracket.versions". To keep every design's versions in one folder instead, type its full path in **Preferences > Versions > Versions folder**. Two designs with the same name in different folders get folders of their own there.

## Preferences > Versions
| Setting | What it does |
| --- | --- |
| Versions kept | How many older versions each design keeps: Off, 10, 25, 50 (the default), 100 or 250. Past that number the oldest go when you save. Milestones are kept whatever the number. Off keeps no new versions and leaves the ones kept as they are. |
| Ask for a description on Save | Save asks for the version's description first (off by default). Cancel there cancels the Save. Save All does not ask. |
| Versions folder | Blank keeps a hidden folder beside each design. A full path keeps them all there. |

## Steps: go back to an older version
1. Choose [Version History…](cmd:file.versions).
2. Pick the version and choose **Open** to look at it first. It opens read-only in a tab of its own.
3. To make it the design again, pick it and choose **Promote**. The design as it is now is kept as a version, so nothing is lost.

## Steps: mark a version you sent out
1. In Version History, pick the version.
2. Choose **Make Milestone** and type a name, for example "Sent to the shop".
3. The row shows a star and the name. A milestone is never pruned.

## Steps: see what changed
1. Pick an older version and choose **Compare**: it is compared with the latest. Or Ctrl+click two versions first.
2. Switch between **Overlay** and **Side by Side**.
3. Click a body in the list to find it. Choose **Done** when you are finished.

## Recovered work
A design you get back with [Recover Unsaved Work…](cmd:file.recover) saves as a new version described "Recovered unsaved work", unless you give it a description of your own.

> Tip: Save Copy As in Version History writes an older version as a design of its own, to start something new from it.
