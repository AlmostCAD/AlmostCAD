---
program: suite
area: The hub
kind: guide
keywords: [command search, command palette, find a command, search commands, toolbox, ctrl k, quick open, switch program, recent, where is the button]
related: [suite-hub, suite-shortcuts, suite-troubleshoot-did-not-answer, vec-getting-started]
order: 30
---
# Ctrl+K command search

Press {{key:Ctrl+K}} anywhere in the hub to find a command, switch to another program or open a recent file, by typing a few words. You do not need to know where the button is.

## How to use it

1. Press {{key:Ctrl+K}}. A search box opens over the program you are in. The words **in (program)** show whose commands it is searching.
2. Type what you want, in your own words: "flat pattern", "redline", "export", "square to round". Shop words work as well as the program's names, so "gauge", "tin" and "brake" find what you expect.
3. Move with {{key:Up}} and {{key:Down}} (or {{key:Tab}} and {{key:Shift+Tab}}). {{key:PgDn}} and {{key:PgUp}} jump eight rows.
4. Press {{key:Enter}} to run the lit row. Press {{key:Esc}} to close. Clicking outside the box closes it too.

You can also click the search button at the right of the tab strip.

## What it lists

With nothing typed, it shows your recent picks for that program, the programs to **Switch To**, and your **Open Recent** files.

When you type, you get up to three groups:
- **Commands**: every command of the program that is showing. In AlmostCAD that is every workspace, so a command from another workspace takes you there first.
- **Switch To**: Home and the programs. Type "pdf", "vector" or "cam" and the program comes first.
- **Open Recent**: files from AlmostCAD, AlmostPDF, AlmostVector and AlmostTakeoff. AlmostVector lists its commands too, so Ctrl+K over its tab searches them.

Each command row shows where the button lives (for example DESIGN › SOLID › CREATE) and its key, if it has one. So the search also teaches you where things are.

## Grayed rows

A command that cannot run right now is grayed, and the line at the bottom of the box says why. For example "Works inside a sketch: start one with Create Sketch, or double-click a sketch", or "Needs a takeoff open in TAKEOFF (Open Takeoff…)". Enter on a grayed row only shows the reason. It never runs a weaker row in its place.

## Tips

- Initials work: "cf" finds Contour Flange.
- Commands you picked before come first next time.
- On Home and in AlmostCAM there are no commands to list. The box then switches programs and opens files. AlmostCAM's own commands are on its page.
- If a program is still starting, you see a line such as "AlmostPDF did not answer (still starting): its commands are not listed". Wait a moment and press {{key:Ctrl+K}} again. See [A program says it did not answer](help:suite-troubleshoot-did-not-answer).
- In AlmostCAD you can type a shop fitting number (151, 303, 907) to open that duct fitting. {{key:S}} opens AlmostCAD's own toolbox search, which finds the same things.
- In the web version {{key:Ctrl+K}} works the same. {{key:Ctrl+Tab}} belongs to the browser there.
