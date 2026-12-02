---
program: jdcad
area: DESIGN
kind: command
commands: [file.close]
keywords: [close, close design, close tab, close document, close drawing tab, ctrl w]
related: [cad-guide-several-designs, cad-file-closeall, cad-file-new, cad-file-saveall]
order: 34
---
# Close Tab

Close Tab closes the tab you see. A design tab closes the design, with its drawing tabs. A drawing tab closes only that drawing; its design stays open.

## How to use it
1. Choose **File > Close Tab**, or press {{key:Ctrl+W}}.
2. If it is a design with unsaved changes, AlmostCAD asks: "Save changes to "(name)"?"
3. A design closed: the design tab after it comes up, or the one before it when it was the last. A drawing tab closed: its design comes up in DESIGN.

## The three answers (for a design tab)
A drawing tab closes without a question.
| Answer | What happens |
| --- | --- |
| Save | Saves the design, then closes it. A design that was never saved asks for a file name first. |
| Don't Save | Throws the changes away, and the recovery copy of them too. |
| Cancel | The design stays open. |

## Tips
- The **x** on a tab, or a click on the tab with the middle mouse button, closes that tab the same way, even when it is not the one you see.
- Closing the last design leaves a new, empty design open.
- A drawing tab closed this way is still in the design. Open it again from the browser's Drawings folder or **File > Open Drawing**.
- {{key:Ctrl+W}} does nothing while a box is waiting for your answer.

## Where it is
{{ui:File menu › Close Tab}} · key {{key:Ctrl+W}}

{{show:file.close}}
