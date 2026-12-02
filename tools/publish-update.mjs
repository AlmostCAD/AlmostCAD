#!/usr/bin/env node
/**
 * Puts a built JDcad release into an update folder, where the JDcad copies that check it find it.
 *
 *   node tools/publish-update.mjs --to <update folder> [--from release/installer] [--channel latest|beta]
 *
 * Copies AlmostCAD-Setup-<version>.exe and its .blockmap first, then <channel>.yml last (written to a temporary name and
 * renamed), so a copy that checks mid-way never reads a version whose installer is not there yet. A release for everyone
 * (latest) also becomes the testers' (beta.yml) unless the testers already have something newer. Older installers stay
 * in the folder: an update downloads only the blocks that changed by comparing with the blockmap of the version it has.
 * Pulling a bad release back = publishing a higher version number (a copy never goes back to an older one by itself).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const log = (...a) => console.log('[publish]', ...a);

/** The version and installer file a channel file names (electron-builder's yml: `version:` and `path:`). */
export function readChannelFile(text) {
  const t = String(text || '');
  const version = (/^version:\s*['"]?([^'"\r\n]+?)['"]?\s*$/m.exec(t) || [])[1] || '';
  const file = (/^path:\s*['"]?([^'"\r\n]+?)['"]?\s*$/m.exec(t) || [])[1] || '';
  return { version, file };
}

/** a > b for x.y.z[-pre] versions (a pre-release is older than its release). */
export function newerVersion(a, b) {
  const parse = (v) => {
    const s = String(v || '').replace(/^v/i, '');
    const i = s.indexOf('-');
    return { n: (i < 0 ? s : s.slice(0, i)).split('.').map((x) => parseInt(x, 10) || 0), pre: i < 0 ? '' : s.slice(i + 1) };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) if ((x.n[i] || 0) !== (y.n[i] || 0)) return (x.n[i] || 0) > (y.n[i] || 0);
  if (x.pre === y.pre) return false;
  if (!x.pre) return true;
  if (!y.pre) return false;
  return x.pre > y.pre;
}

/** Which channel files a release writes: latest -> latest (+ beta unless beta is newer); beta -> beta. */
export function channelsToWrite(channel, version, current) {
  if (channel === 'beta') return ['beta'];
  const beta = current && current.beta;
  return beta && newerVersion(beta, version) ? ['latest'] : ['latest', 'beta'];
}

function copyAtomic(src, dst) {
  const tmp = `${dst}.publishing`;
  fs.copyFileSync(src, tmp);
  fs.renameSync(tmp, dst);
}

export function publish({ from, to, channel = 'latest' }) {
  if (!['latest', 'beta'].includes(channel)) throw new Error('channel must be latest or beta');
  const ymlIn = path.join(from, `${channel}.yml`);
  if (!fs.existsSync(ymlIn)) throw new Error(`${ymlIn} not found: build with "node tools/build-installer.mjs --channel ${channel}" first`);
  const text = fs.readFileSync(ymlIn, 'utf8');
  const { version, file } = readChannelFile(text);
  if (!version || !file) throw new Error(`${ymlIn} does not name a version and an installer`);
  const setup = path.join(from, file);
  for (const f of [setup, `${setup}.blockmap`]) if (!fs.existsSync(f)) throw new Error(`${f} not found`);
  fs.mkdirSync(to, { recursive: true });
  const current = {};
  for (const ch of ['latest', 'beta']) {
    const f = path.join(to, `${ch}.yml`);
    if (fs.existsSync(f)) current[ch] = readChannelFile(fs.readFileSync(f, 'utf8')).version;
  }
  if (current[channel] && !newerVersion(version, current[channel])) {
    throw new Error(`the ${channel} channel already has ${current[channel]}: publish a higher version than that (never the same number twice)`);
  }
  copyAtomic(setup, path.join(to, file));
  copyAtomic(`${setup}.blockmap`, path.join(to, `${file}.blockmap`));
  const wrote = channelsToWrite(channel, version, current);
  for (const ch of wrote) {
    const tmp = path.join(to, `${ch}.yml.publishing`);
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, path.join(to, `${ch}.yml`));
  }
  return { version, file, channels: wrote };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const val = (flag, def) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : def);
  const to = val('--to');
  if (!to) {
    console.error('usage: node tools/publish-update.mjs --to <update folder> [--from release/installer] [--channel latest|beta]');
    process.exit(2);
  }
  try {
    const r = publish({ from: path.resolve(val('--from', path.join(HERE, '..', 'release', 'installer'))), to: path.resolve(to), channel: val('--channel', 'latest') });
    log(`AlmostCAD ${r.version} (${r.file}) is in ${path.resolve(to)} for: ${r.channels.map((c) => (c === 'latest' ? 'everyone' : 'testers')).join(' + ')}`);
  } catch (err) {
    console.error(`[publish] ${err.message}`);
    process.exit(1);
  }
}
