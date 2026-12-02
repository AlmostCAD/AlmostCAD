---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.tools]
keywords: [tools, end mill, drill, insert, feeds and speeds, sfm, chip load, holder]
related: [cad-guide-cam-milling, cad-guide-cam-turning]
order: 26
---
# Tool Library

The Tool Library holds the sample tools and **My Tools**, the shop's own, kept on this PC.

## How to use it
1. Click {{ui:MANUFACTURE > MILLING > MANAGE > Tool Library}}.
2. Pick **Milling tools** or **Turning tools**, then a tool.
3. A sample tool cannot be changed: click **Copy to My Tools** to make your own copy, or **New Tool** for a new one. **Delete** removes one of My Tools. The open design's operations that run it keep the tool and its feeds and speeds (the toast names them), so their toolpaths and times do not change.
4. Change its number, type, description, sizes (diameter, corner radius, flutes, flute length, stickout, tip angle; for turning tools the nose radius, the blade width and the trailing angle) and material (carbide or high speed steel).
5. In **FEEDS AND SPEEDS**, pick a material and set the surface speed and the chip load (turning tools: the feed per revolution) for that tool in it.
6. Click **OK** to keep My Tools. A tool that is not whole (no diameter, a corner radius too big ...) is refused in words.

## The numbers
The spindle speed is the surface speed x 3.82 / the diameter, held to the machine's top speed. The feed is the speed x the flutes x the chip load, held to the machine's top feed. A drill feeds its feed per revolution, a tap its pitch each turn. The material table's numbers are starting points for a rigid machine: check them with the tool maker. The sample library has face mills, flat, ball and bull nose end mills, a chamfer mill, a spot drill, drills, taps and a thread mill, and turning, finishing, grooving, threading and parting inserts and drills.
