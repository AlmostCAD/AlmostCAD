// The Takeoff Standards in force (pure): standards.json with the shop's own from Preferences > Takeoff Standards over
// it (prefs.takeoff.std, group by group). TAKEOFF reads them (workspace.js), and so does a shop drawing's duct plan
// (drawings/views.js, 0.64.0).
import STANDARDS from './standards.json' with { type: 'json' };

export function takeoffStandards(prefs) {
  const own = prefs?.takeoff?.std || {};
  const out = {};
  for (const [k, v] of Object.entries(STANDARDS)) {
    if (k.startsWith('_')) continue;
    out[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...v, ...(own[k] || {}) } : v;
  }
  return out;
}
