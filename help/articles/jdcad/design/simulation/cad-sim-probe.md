---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.probe]
keywords: [probe, value at point, pick value, read value]
related: [cad-guide-sim-vibration-heat-buckling]
order: 111
---
# Probe

Probe reads a result at a spot. While it is on, click the colored part: a tag shows the value there (the safety factor, stress in ksi, displacement in inches, temperature in °F...). Click **Probe** again to turn it off and take the tags off. Changing the result shown takes them off too.

To read a value without the mouse, click **Probe a Point…** in the RESULTS panel and type a point (x, y, z): you get the value of the result shown at the surface nearest that point.

It works on solved studies of solid bodies.

## Where it is
{{ui:SIMULATION › RESULTS › DISPLAY}}

{{show:sim.probe}}
