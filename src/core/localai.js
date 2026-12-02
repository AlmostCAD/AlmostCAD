// Local AI, the renderer's half (pure): the settings' shape, the server rule and the words for it - the same as
// electron/ai.cjs's (test/ai-config.test.mjs keeps the two equal). The models run on this PC or the shop's network;
// a server is "port" (LM Studio on this PC) or "machine:port".

export const DEFAULT_PORT = 1234;

/** The two jobs and what each is for. */
export const JOBS = {
  brain: 'the big model that plans and calls the tools',
  worker: 'reads a piece of a sheet and fills a row',
};

/** Seconds with nothing from the AI before a question ends (Preferences > Local AI > Give up after): 1 to 600, 60 at first. */
export const IDLE_SEC_DEFAULT = 60, IDLE_SEC_MIN = 1, IDLE_SEC_MAX = 600;

/** What the settings start as. */
export const DEFAULT_AI = () => ({ brain: { host: '', port: DEFAULT_PORT, model: '', cpuExperts: 0.6 }, worker: { host: '', port: DEFAULT_PORT, model: '' }, eval: null, idleSec: IDLE_SEC_DEFAULT });

/**
 * The AI server stays on this PC or on the shop's own network: loopback, a private IPv4 (10/8, 172.16/12,
 * 192.168/16), a link-local address or a plain machine name - never an address out on the internet.
 */
export function isLanHost(host) {
  const h = String(host || '').trim().toLowerCase();
  if (!h || h.length > 253) return false;
  if (h === 'localhost' || h === '::1' || h === '[::1]') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (m.slice(1).some((x) => Number(x) > 255)) return false;
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  return /^[a-z0-9]([a-z0-9-]{0,62})(\.(local|lan|home|internal))?$/.test(h);
}

const hostOf = (v) => { const h = String(v || '').trim(); return h && isLanHost(h) && h !== '127.0.0.1' && h.toLowerCase() !== 'localhost' ? h : ''; };

/** "port" or "machine:port" typed by a person -> { host ('' = this PC), port } or { error } (the words for a toast). */
export function parseServer(text) {
  const s = String(text ?? '').trim();
  if (!s) return { error: 'Type the port of LM Studio\'s server on this PC, or machine:port for one on the shop\'s network' };
  const at = s.lastIndexOf(':');
  const hostPart = at > 0 ? s.slice(0, at).trim() : '';
  const p = Number(at > 0 ? s.slice(at + 1) : s);
  if (!(Number.isInteger(p) && p > 0 && p < 65536)) return { error: 'The port is a whole number from 1 to 65535' };
  if (hostPart && !isLanHost(hostPart)) return { error: 'The machine is a name or an address on the shop\'s network (SHOP-PC or 192.168.1.20); nothing out on the internet' };
  return { host: hostOf(hostPart), port: p };
}

/** What a Server box shows for a job. */
export const serverText = (job) => (job.host ? `${job.host}:${job.port}` : String(job.port || DEFAULT_PORT));

/** The score line: how the worker did on the person's corrections the last time it was scored. */
export function evalWords(ev) {
  if (!ev || !ev.total) return 'Not scored yet: AlmostTakeoff > REVIEW > AI Fill > Score it on the rows you corrected';
  const when = ev.at ? new Date(ev.at) : null;
  const day = when && !Number.isNaN(when.getTime()) ? when.toLocaleDateString() : '';
  return `${ev.model || 'The worker'} read ${ev.right} of ${ev.total} corrected value${ev.total === 1 ? '' : 's'} right${ev.blank ? `, ${ev.blank} left blank` : ''}${ev.set ? ` on ${ev.set}` : ''}${day ? ` (${day})` : ''}`;
}

/** The expert-layer choices for the brain (what share of its expert layers stays in RAM). */
export const EXPERT_CHOICES = [['0.2', '20% in RAM (a 32 GB card)'], ['0.4', '40% in RAM (a 24 GB card)'], ['0.6', '60% in RAM (a 12 GB card)'], ['0.8', '80% in RAM (an 8 GB card)']];
