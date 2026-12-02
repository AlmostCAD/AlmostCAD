---
id: vec-troubleshoot-dxf-size
title: A DXF comes in the wrong size
program: jdvector
area: Files
kind: troubleshoot
keywords: [dxf wrong size, too big, too small, 25.4, units, millimeters, inches, scale, choose the units, tiny, huge]
related: [vec-guide-place, vec-guide-dxf, vec-guide-measure, vec-guide-transform-tools]
order: 100
summary: Why a DXF opens 25.4 times too big or too small, and how to read it in the right units.
---
# A DXF comes in the wrong size

A DXF stores plain numbers. Whether 25.4 means one inch or 25.4 inches depends on the units the file was written in. If the file does not say, AlmostVector reads the numbers as inches. A drawing made in millimeters then comes in 25.4 times too big.

## Check first
1. Pick the **Measure** tool and measure a side you know. The number is in the INFO panel. See [Measure](help:vec-guide-measure).
2. Compare it to what it should be.

## Open it again and pick the units
1. Close the drawing without saving.
2. Open the file again with {{ui:File › Open…}} (or use {{ui:File › Place…}}).
3. When a window headed **Choose the units** asks, pick the right ones: **Inches**, **Millimeters**, **Feet**, **Centimeters** or **Meters**. The line under the list shows what each choice makes of your drawing, like "That makes the drawing 12" x 6"". Pick the one that matches the part.
4. Click **Open** (or **Place**).

The warning at the top of the notes says "This file does not say what its units are, so its numbers were read as inches". If you never saw the **Choose the units** window, the file stated its units itself.

## If the file stated the wrong units
Some programs write the wrong units in the header. AlmostVector trusts what the file says, so it does not ask. Fix it by hand:
1. Select everything with {{key:Ctrl+A}}.
2. Pick {{ui:Object › Transform › Scale…}}.
3. Choose **Uniform** and type the percentage. From millimeters read as inches, that is 3.937%. For the other way round, 2540%.
4. Click **OK**.

**Scale strokes** is off by default, so line weights stay as they are.

> Tip: Your last choice in the Choose the units window is remembered and offered first next time. A file marked metric starts on Millimeters.
