---
id: vec-guide-layers
title: Layers
program: jdvector
area: Panels
kind: guide
commands: [window.panel.layers]
keywords: [layers, layer panel, new layer, delete layer, hide, lock, rename, layer color, drag to reorder, active layer, objects list]
related: [vec-guide-arrange, vec-guide-group, vec-guide-dxf, vec-guide-selection]
order: 21
summary: Keep parts on separate layers, hide or lock them, reorder by dragging, and see how layers become DXF layers.
---
# Layers

The **LAYERS** panel is docked at the bottom of the right column. Show or hide it in the Window menu. It lists the layers with the top layer first, and the objects on each.

## What a row has
- An **eye** to show or hide.
- A **lock**.
- A fold arrow (**Show Contents** or **Hide Contents**) when the layer or group has things in it.
- A color chip. It is the color that layer's outlines and selection are drawn in. Click it to pick another.
- The name.

## What you can do
- **Make a layer active:** click it. New drawing goes on the active layer.
- **Select an object:** click its row. {{key:Shift}} or {{key:Ctrl}} toggles.
- **Rename:** double-click the name, type, and press {{key:Enter}} to keep it or {{key:Esc}} to cancel.
- **New layer / delete layer:** the **New Layer** and **Delete Layer** buttons at the bottom. Delete Layer removes the active layer. You cannot delete the last one.
- **Move things:** drag a row onto another. A layer goes among layers. An object goes onto a layer, into a group, or beside another object. A line shows where it will land. One drag is one undo step.
- **Right-click** a row for Rename, Hide or Show, Lock or Unlock, and Delete.

## Layers and your DXF
On export, each AlmostVector layer becomes one DXF layer with the same name (the two R12 file types change spaces and other odd characters to an underscore and keep at most 31 characters). Hidden layers and hidden objects are not exported. A DXF you open or place comes in with its layers too. See [DXF files for the plasma table](help:vec-guide-dxf).

> Tip: Put the cut lines on one layer and notes or marks on another. Hide the marks layer before you export, and only the cut lines go out.
