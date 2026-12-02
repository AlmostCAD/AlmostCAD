---
program: jdcad
area: DESIGN
kind: command
commands: [motion.fold]
keywords: [fold animation, unfold animation, show how it bends, bend sequence, flat to folded, folding, fold view, sheet metal animation, press brake]
related: [cad-motion-sliders, cad-motion-explode, cad-guide-motion]
order: 152
---
# Fold Animation

Fold Animation shows your sheet metal parts folding up from their flat patterns. The parts lie flat first, then every bend folds up to the shape you modeled. The model itself does not change.

## How to use it
1. Click **Fold Animation** in the MOTION menu.
2. The Sliders panel opens and the parts play from flat to folded.
3. To stop at any point, use the **FOLD** row of the Sliders panel: drag the **Folded** slider, or type a percent and press Enter. 0 % is flat, 100 % is the part as modeled.
4. **Flat** lays the parts flat. **Folded** folds them back up.

## Tips
- Every bend opens by the same share, and each part's base stays where it is: the face its flat pattern lies on.
- The flat shape is the same blank as the part's flat pattern, its DXF and the shop's.
- Only sheet metal parts fold. Other bodies stay as they are, and so do hidden ones.
- While a command, a sketch or a flat pattern is open, the parts show as modeled. The Sliders panel says why.
- It is only a view: there is no Undo step, and the design always opens with the parts folded.
- A part that cannot be laid flat stays folded, and the FOLD row says which part and why.
- An exploded view and the fold work together: a part pulled out folds where it is shown.

## Where it is
{{ui:DESIGN › SOLID › MOTION}}

{{show:motion.fold}}
