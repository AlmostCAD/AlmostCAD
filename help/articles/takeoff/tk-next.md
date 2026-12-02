---
program: takeoff
area: REVIEW
kind: command
commands: [next]
keywords: [next problem, next check, to check, go to next, find rows to check, review next, shift n]
related: [tk-accept, tk-edit, tk-guide-review]
order: 30
---
# Next to Check

Goes to the next row marked ! (to check) and shows it on its sheet.

## How to use it
1. Open a drawing set.
2. Click **Next to Check** or press {{key:N}}.
3. The row is picked. Its sheet shows with the row outlined, and its card says why it needs a look.
4. Accept it ({{key:A}}) or edit it ({{key:F2}}). After an accept, the next one is picked for you.

## Options
| Key | What it does |
| --- | --- |
| {{key:N}} | The next row to check |
| {{key:Shift+N}} | The one before |

## Tips
- It goes through every list: schedules, then air devices, runs and the rest. At the end it starts over.
- With no row picked, it starts at the top of the list on show.
- When nothing is left, a message says "Nothing left to check: every row was read right or checked".
- The count of rows to check is in the left panel, and the status bar says "N to check".

## Where it is
{{ui:REVIEW}} · key {{key:N}}

{{show:next}}
