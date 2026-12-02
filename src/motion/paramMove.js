// (0.114.0) A joint's value set by its parameter (the AI's set_parameter, the Parameters window) moves the way a drag,
// the Sliders and Drive Joints move it: a motion a Motion Link drives moves its leader (and so itself), and with contact
// sets on the move stops where the parts touch. Without either, a parameter is set as any other.
import { linkDriving, leaderFor } from '../doc/motionlinks.js';

/** How a value for parameter `name` must be set: { link (the link driving it, or null), guarded } or null for plainly. */
export function motionRoute(app, name) {
  const doc = app.doc;
  const link = linkDriving(doc, name);
  const lead = link ? leaderFor(doc, name, 0).name : name;
  const guarded = !!app.contact?.guards(lead);
  return link || guarded ? { link, leader: lead, guarded } : null;
}

/**
 * Move joint parameter `name` to `value` (inches / degrees) as one undo step through the live path. -> { moved (the
 * parameter set: the leader for a driven motion), value (where `name` ended), wanted, link (its name), stopped
 * ({ a, b } body names) }.
 */
export async function setJointValue(app, name, value, label = `Change ${name}`) {
  const doc = app.doc;
  const route = motionRoute(app, name) || { link: null, leader: name };
  const live = app.live;
  const g = live.begin(label);
  live.set(name, value);
  live.end();
  await live.idle();
  const st = app.contact?.stopped;
  const nm = (id) => doc.bodyState?.(id)?.name || id;
  const stopped = st && app.contact.baseFor === g ? { a: nm(st.a), b: nm(st.b) } : null;
  return { moved: route.leader, value: doc.paramValue(name), wanted: value, link: route.link?.link?.name || null, stopped };
}

/** The words for what setJointValue did, or '' when the value was simply reached. */
export function jointMoveWords(app, name, r, fmt) {
  const out = [];
  if (r.link) out.push(`${name} follows ${r.moved} through ${r.link}: ${r.moved} moved to ${fmt(app.doc.paramValue(r.moved), r.moved)}`);
  if (r.stopped) out.push(`stopped at contact: ${r.stopped.a} touches ${r.stopped.b} (contact sets are on), ${name} is ${fmt(r.value, name)}`);
  return out.join('; ');
}
