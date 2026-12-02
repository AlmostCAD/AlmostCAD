---
program: jdcad
area: DESIGN
kind: command
commands: [delete]
keywords: [remove, erase, trash, get rid of, delete body, delete feature, delete key]
related: [cad-guide-timeline, cad-guide-components]
order: 46
---
# Delete

Delete removes what you have picked: sketch geometry, bodies, components or timeline steps.

## How to use it
1. Pick what to remove. In a sketch, pick curves. Out of a sketch, pick bodies or components in the browser, or steps in the timeline.
2. Click **Delete** or press {{key:Delete}}.

## What gets deleted
| Picked | What happens |
| --- | --- |
| Sketch curves | They are removed from the sketch. |
| Timeline steps | The steps are deleted. If other steps use them, you are asked "... depend on the selection and will show errors. Delete anyway?" |
| Bodies | The bodies are deleted. |
| Components | You are asked first, then the component and what is in it are deleted. |

## Tips
- A face, an edge or a corner is not deleted on its own. AlmostCAD says to pick the body in the browser or its step in the timeline.
- If nothing useful is picked, it says "Select bodies, components, sketch geometry or timeline features to delete".
- Undo brings back anything deleted.

## Where it is
{{ui:DESIGN › SOLID › MODIFY}} (open the menu under the group name) · key {{key:Delete}}

{{show:delete}}
