---
program: jductcam
area: Takeoff
kind: guide
commands: []
keywords: [spec, specification, auto spec, pressure class, smacna, job spec, fitting standards, reinforcing, joint, duct styles, connector library, seam library, corner notch designer, accessories, precedence, why, starter specs, rect round oval]
related: [cam-property-grid, cam-seam-construction, cam-material-gauge, cam-connectors, cam-standards-screen, cam-presets]
order: 33
summary: What Auto (spec) means, how a spec picks the gauge, connector, lock and construction, and where to set specs up.
---
# Specs and Auto

A **spec** is how your shop builds duct for one pressure class: the gauge, the joint and the reinforcing by size, and how a straight is built by perimeter. When you leave a box on **Auto (spec)**, the spec fills it in for you.

## Where you see Auto

The **Gauge**, **Connector**, **Lock** and **Construction** lists all start with **Auto (spec)**. Under the lists, a line says what Auto picked and why. For example:

- "Spec: label — why": which spec was used.
- "Gauge → 24 ga (source): why": the gauge it chose and where that came from.

If a line shows a warning, read it before you cut. Auto never hides what it did.

## Who wins

For one box, the answer comes from the first of these that has one:

1. The item's own box, if you picked something other than Auto.
2. The **fitting standard** for that fitting type, set in Shop Standards.
3. The item's **spec**.
4. The **Job spec**.

## The Spec and Job spec boxes

They are in the **SEAM & CONSTRUCTION** section.

- **Spec**: **Auto — by pressure class** picks the spec set up for the item's pressure class. **None — the shop's default spec** uses the default. Or pick a spec by name.
- **Job spec**: the spec every item falls back to when its own spec is Auto and no spec is set up for its pressure class.

## Steps: let the spec choose

1. Select the item.
2. Set **Pressure class**.
3. Leave **Gauge**, **Side A conn.**, **Lock** and **Construction** on **Auto (spec)**.
4. Read the Auto lines under the lists.
5. Check the flat patterns and the COMPUTED box.

> Note: Pressure class changes the cut when a box is on Auto. With everything picked by hand it changes only the label.

## Setting up specs

The **SPECIFICATIONS** card is on the Shop Standards tab. Unlock editing first. See [Shop Standards](help:cam-standards-screen).

- **ADD**, **CLONE**, **RENAME** and **DELETE** manage the list of specs. **MAKE DEFAULT** sets the default one. **Built in** specs can be cloned and changed.
- A spec has a pressure class, a material, a seam and a joint spacing.
- Tables by size: **RECT** rows by the largest side (gauge, joint, joint class and angle, intermediate reinforcing), **ROUND** rows by diameter, **FLAT OVAL** rows by major width, and **DUCT STYLES** by perimeter (how a straight is built, lined or unlined).
- **FITTING STANDARDS**: for a fitting type, the value a box on Auto takes before the spec is asked.

The starter specs follow SMACNA. Every row is flagged VERIFY. Check each against the printed standard before you rely on it.

A duct style can name **1-piece wrap**, **L**, **U + flat panel**, **4 pieces** or **Pinwheel**. The U + flat panel style is not built yet, so it cuts as L, and the Auto line says so.

## The connector and seam library

Below the specs, the **CONNECTOR & SEAM LIBRARY** lets the shop add, clone, rename, delete or hide a connector or a seam. Each has its allowances, notch, maximum gauge, cost and labor. Added ones show up in the connector and lock lists. Hidden ones leave the lists.

**ACCESSORIES PER CONNECTOR END** lists the cleats, corners or gasket a connector end takes: what is counted, how many, the unit and the cost. They go on the shop ticket and the estimate.

The **CORNER NOTCH DESIGNER** draws the corner of a female, male or plain end at true size over the corner the engine cuts today, with up to eight lines.

All of this is saved with **SAVE & LOCK**. **CANCEL** puts it back.
