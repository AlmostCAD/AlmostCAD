---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.joints, joints.add, joints.motion]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 128
---

# almost.joints

Joints between components, and machine axes and motion studies.

## almost.joints.add

A joint between two components (the joint command's inputs).

```
function add(inputs: object, options?: object): Promise<any>;
```

## almost.joints.motion

Machine axes and motion studies (the motion call): { action, name, seconds, steps, at }.

```
function motion(options: object): Promise<any>;
```

See also: [Scripting API reference](help:cad-scripting-api).
