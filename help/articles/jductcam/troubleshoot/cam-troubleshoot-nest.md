---
program: jductcam
area: Troubleshooting
kind: troubleshoot
commands: []
keywords: [will not nest, does not fit the coil, tall, exceeds nest limit, over coil split, cannot place on an empty sheet, blank too wide, too long, nest error, closer than part gap, off the sheet, not in the nest, oversize, table length, mix gauge]
related: [cam-nesting, cam-nest-manual-layout, cam-computed-box, cam-fitting-straight, cam-shop-rules, cam-nest-extras]
order: 133
summary: A job that will not nest: the messages, and how to fix each one.
---
# A job that will not nest

A piece is too big for the coil, too long for a sheet, or your hand layout breaks a rule. The messages name the piece.

## How you notice

- The COMPUTED box says **OVER COIL — SPLIT** or **OVER STOCK — SEE NOTES**, and the blank size is red.
- The item's row says "not in the nest" and why.
- The Nest tab shows a warning mark and a message under the header. If the engine refused the job, the sheets are marked **STALE — LAST GOOD RUN**.
- The preview says "Nothing in this job is cut yet" when every item needs an answer or a fix.

## The messages

| Message | Meaning | Fix |
| --- | --- | --- |
| "… not in the nest - …" | A piece is longer than the table cuts, or wider than the coil both ways. The message gives a fix, such as "split the run into joints of … or less", and the sizes and limits. | Do what it says. A piece wider than the coil can be cut in parts with OVERSIZE PIECES. |
| "… tall does not fit the … coil (… usable)" | The blank is wider across the coil than the coil width less its margins, even turned. | Make the item smaller, change the construction, or split it into two items. |
| "… long exceeds the … nest limit - the table cuts parts up to … long" | The blank is longer than a sheet can be. | Shorten the length and use two items, or cut it in parts. |
| "… cannot place on an empty sheet" | A piece fits nowhere on its own. | Check its size and the nest rules on Shop Standards. |
| "nothing to nest" | No item has a width, depth and length above zero. | Fill in the sizes. |

## Steps

1. Click the item named in the message.
2. Read **Blank (each)** and the **Coil fit** row in the COMPUTED box.
3. If the blank is too wide, try these in order:
   1. Change **Construction** to **Two L pieces**. Each piece carries half the girth.
   2. Reduce the width or depth.
   3. Split the duct into two items, side by side.
   4. Cut it in parts: set the **Too big for the table** choice in OVERSIZE PIECES on the Nest tab. See [Fillers, oversize pieces and remnants](help:cam-nest-extras).
4. If the blank is too long, shorten the **Length** and add a second item for the rest. **+ RUN…** does this for a long run.
5. Check that **Allow rotation** on Shop Standards is 1. With rotation on, the nest may turn a long piece across the coil.
6. Look at the Nest tab again.

## Messages from a hand layout

If you moved a part, the line under the Nest header may say a part starts off the start of the sheet, hangs past the coil edge, runs past the end of the table, or overlaps or is too close to another part. Each message says how far to move it. Move the part back, press **UNDO**, or press **RE-NEST AUTO**. If the message mentions the hold-off at the coil edge and you cut right to the mill edge, set **Coil side hold-off** to 0. A sheet cannot hold two gauges or two materials: "sheet 2 would mix 24 ga … and 22 ga …". See [Moving pieces on the sheet](help:cam-nest-manual-layout).

## Tips

- The Coil fit row uses the coil width on Shop Standards, the same one the nest uses.
- A job with several gauges or materials nests each on its own sheets. That is not an error.
- A nest that works but looks wasteful is not an error. Read the utilization on each sheet card.
