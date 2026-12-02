---
program: jdcad
area: DESIGN
kind: command
commands: [scripts.textCommands]
keywords: [text commands, console, javascript console, command line, script output, console.log, print]
related: [cad-scripts-dialog, cad-guide-writing-scripts, cad-scripting-api]
order: 111
---
# Text Commands

Text Commands shows or hides the TEXT COMMANDS panel: one line of JavaScript at a time, with the same `almost` object scripts use. It is also where scripts and add-ins print.

{{ui:DESIGN › UTILITIES › ADD-INS › Text Commands}} · {{show:scripts.textCommands|Show me}}

## Run a line
1. Click **Text Commands**. The panel opens low on the left, beside the browser.
2. Type a line in the box at the bottom, for example `(await almost.state()).bodies.length`, and press Enter or click **Run**.
3. The panel shows your line, then its answer. An error shows in red with its line, for example "line 1: nope is not defined".

A line can use `await`. Something you keep with `var` stays for the next line: `var w = 24` then `w / 2`.

## Keys
- **Up** and **Down** go back through the lines you ran (the last 50).
- **Escape** clears the box.
- **Ctrl+Z** in the empty box is the design's undo.

Each line's changes to the design are one undo step, called "Text command". **Stop** ends a line that is still running (what it changed so far stays). **Clear** empties the panel.

## What scripts print
`console.log` in a script or add-in writes a line here, starting with its name: "Plate Maker: plate made". Errors of scripts and add-ins show here too, with the file and line.

See also: [Scripts and Add-Ins](cmd:scripts.dialog), [Scripting API reference](help:cad-scripting-api).
