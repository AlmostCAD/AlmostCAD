---
program: takeoff
area: REVIEW
kind: command
commands: [accept]
keywords: [ok, approve, confirm row, it is right, mark good, a key]
related: [tk-next, tk-edit, tk-guide-review]
order: 40
---
# Accept

Says the picked row is right as it reads. The ! goes, and the row is marked as accepted by you.

## How to use it
1. Pick a row in a list, or click it on the sheet.
2. Click **Accept** or press {{key:A}}.
3. If the row was marked to check, the next one is picked for you. After the last one, a message says "That was the last one to check".

## Tips
- Holding the key down accepts one row, not the rows after it.
- A row the AI filled in stays to check until you accept it. See [Ask AI](help:tk-guide-ask-ai).
- A row you left out is brought back by Accept.
- A character is learned, not accepted. For one in the **Characters** lists, type what it is first with Edit. The message is "A character is learned, not accepted: type the character it is (Edit, F2)".
- To take an accept back, right-click the row and choose **Use the Reading**.
- Everything you accept is kept for this set and used by every send.

## Where it is
{{ui:REVIEW}} · key {{key:A}} · right-click list on a row

{{show:accept}}
