---
program: jdcad
area: DESIGN
kind: command
commands: [file.versions]
keywords: [versions, version history, history, revisions, older version, go back, restore, milestone, promote, compare versions, previous save]
related: [cad-guide-versions, cad-file-save, cad-file-recover]
order: 55
---
# Version History…

Version History… lists the versions every Save kept of the design shown, newest first. From the list you can open an older version, make it the latest again, compare two versions, save one as a design of its own, star it as a milestone or delete it.

## How to use it
1. Choose **File > Version History…**, or right-click the design's tab and choose **Version History…**.
2. The VERSION HISTORY panel lists the versions. Each row has a small picture of the model, the number (**Latest** on the newest one), the date, who saved it and its description ("No description" when it has none).
3. Click a row to pick it. Ctrl+click a second row to pick two versions for Compare. Double-click a row, or press Enter on it, to open it.
   With the keys, {{key:Up}} and {{key:Down}} ({{key:Home}}, {{key:End}}) move the picked row, {{key:Space}} picks the row in focus, {{key:Ctrl+Space}} or {{key:Shift+Enter}} picks it as the second version for Compare, and {{key:Tab}} goes on to the buttons.
4. Use the buttons under the list:

| Button | What it does |
| --- | --- |
| Open | Opens the version in a tab of its own, read-only, named after the design and its number ("Bracket v7"). On the latest version it opens the design itself. |
| Promote | Makes the version the latest. It asks first. The design as it is now is kept as a version too, and the promoted one is saved as the next number, described "Promoted from v3". Grayed on the latest version. |
| Compare | Shows two versions in the viewport and lists what changed. With one row picked it compares that version with the latest; with two picked (Ctrl+click) it compares those two. |
| Save Copy As… | Saves the version as a design file of its own. |
| Make Milestone… | Asks for a name and stars the version. A milestone is never pruned. On a milestone the button reads **Remove Milestone**. |
| Delete Version | Deletes the version from the versions folder. It asks first and cannot be undone. Grayed on the latest version: the latest is the design file itself. |

A grayed button says why when you point at it, for example "Pick a version first".

## Compare
COMPARE VERSIONS shows the two versions in the viewport and puts the design's own bodies aside while it is open.
- **Overlay** draws the newer version, with the older version's changed and removed bodies see-through in red.
- **Side by Side** draws the older version on the left and the newer one on the right.
- Colors: green added, red removed, yellow changed, gray the same.
- BODIES lists the bodies added, removed and changed. Click a row to light that body and turn the view to it; click it again to let it go.
- FEATURES lists the timeline steps added, removed and changed, and the parameters you changed. A step whose size comes from a parameter that changed counts as changed.
- **Done** ends the comparison and puts the design back as it was. Starting a command, or showing another tab or workspace, ends it too.

## A version opened read-only
The tab shows a lock. You can look, measure and copy from it, but anything that would change it is refused with a message that says to Promote it or to use Save Copy As. Save does not save it.

## Good to know
- A design never saved has no versions yet: the panel says to save it first.
- The panel follows the tab shown.
- Promote is refused while the design has unsaved changes: save or undo them first.
- Versions are set in **Preferences > Versions**. See [Versions and milestones](help:cad-guide-versions).

## Where it is
{{ui:File menu › Version History…}}

{{show:file.versions}}
