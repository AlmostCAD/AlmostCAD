// (0.113.0 c119t) The Form step's payload for the worker: its cage as saved (plain numbers: nothing to resolve) and
// its conversion accuracy. Kernel: src/kernel/features/form.js.
import { registerResolvers } from './resolve.js';

registerResolvers({
  form: (ctx, f) => ({ id: f.id, type: 'form', cage: f.cage || null, accuracy: f.accuracy || 'standard' }),
});
