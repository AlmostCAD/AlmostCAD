---
program: jdcad
area: CUT
kind: command
commands: [cut.remnants]
keywords: [offcut, drop, scrap, leftover sheet, remnant]
related: [cad-guide-cut-nesting, cad-cut-stock]
order: 21
---
# Keep Remnants

Keep Remnants puts each nested sheet's offcut into the Stock Library, so the next nest of that material and thickness can use it first.

## How to use it
1. Nest first.
2. Click {{ui:CUT > PROGRAM > STOCK > Keep Remnants}} (also under {{ui:NEST > SHEETS}}).
3. Pick the **Shape** and the **Least Size**.
4. Click **OK**. The toast says how many were kept.

## Options
| Option | What it does |
| --- | --- |
| Shape | **Rectangle past the parts**: the sheet's full width from a part gap past the farthest part to the sheet's end. **As the parts leave it**: the sheet less what the parts take, stepped along their side. |
| Least Size | An offcut shorter or narrower than this is not kept. Starts at 12 in. |
| Take Sheets Off Stock | The sheets cut come off the stock on hand where it is counted, and a remnant that was cut is used up. On at the start. |

Coil keeps no remnant: it goes on. The remnants are saved in your settings; Undo does not take them back.
