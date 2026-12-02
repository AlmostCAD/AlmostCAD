---
program: jdcad
area: DESIGN
kind: command
commands: [computeAll]
keywords: [regenerate, rebuild, recompute, refresh, ctrl b, timeline warnings, timeline errors, yellow, red, check before saving]
related: [cad-guide-timeline-warnings, cad-guide-timeline, cad-parameters]
order: 50
---
# Compute All

Compute All works out every step of the timeline again, from the first. Steps with a warning turn yellow, and steps that fail turn red. Run it before you save.

## How to use it
1. Click **Compute All**, or press {{key:Ctrl+B}}.
2. A message in the lower right says what it found: "Compute All: no warnings or errors", or how many, like "Compute All: 2 warnings, 1 error".
3. The first yellow or red step is picked in the timeline. Point at it to read why. See [When a step turns yellow or red](help:cad-guide-timeline-warnings).

## Tips
- {{key:Ctrl+B}} works anywhere in DESIGN. In a sketch it finishes the sketch first, as the menu item does. It does nothing while you type in a box.
- A command that is open is canceled first.
- You can save with yellow or red steps. The marks stay in the timeline.

## Where it is
{{ui:DESIGN › SOLID › MODIFY}} (open the menu under the group name) · {{ui:DESIGN › SHEET METAL › MODIFY}} · key {{key:Ctrl+B}}

{{show:computeAll}}
