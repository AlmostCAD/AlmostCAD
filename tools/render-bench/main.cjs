// P0 render bench, the Electron side (dev tool, never shipped in JDcad). Run with JDcad's own Electron runtime:
//   <electron.exe> <kit folder> [--out=<folder>] [--quick] [--hp] [--luid=<high>,<low>] [--hidden]
// Serves the kit folder as bench:// (a secure origin, so WebGPU and fetch work), runs window.runBench with
// bench-config.json and writes results.json plus the pictures to the out folder, then quits.
const { app, BrowserWindow, protocol, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const args = process.argv.slice(1);
const flag = (n, d) => { const a = args.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const root = path.join(app.getPath('temp'), 'jdcad-render-bench');
const outDir = flag('out', path.join(root, 'out'));
const tag = flag('tag', 'run');
if (args.includes('--hp')) app.commandLine.appendSwitch('force_high_performance_gpu');
// the cloud container has no GPU: Chromium's SwiftShader WebGPU adapter, tiny pictures (proves the code runs, no speed)
const cloud = args.includes('--cloud');
if (cloud) { app.commandLine.appendSwitch('enable-unsafe-webgpu'); app.commandLine.appendSwitch('enable-unsafe-swiftshader'); }
// extra Chromium switches for experiments: --switches=name=value;name2
for (const s of (flag('switches', '') || '').split(';').filter(Boolean)) { const [k, ...v] = s.split('='); app.commandLine.appendSwitch(k, v.join('=')); }
if (flag('luid', null)) app.commandLine.appendSwitch('use-adapter-luid', flag('luid'));
app.setPath('userData', path.join(root, `data-${tag}`));
fs.mkdirSync(outDir, { recursive: true });

const write = (name, data) => fs.writeFileSync(path.join(outDir, name), data);
const fail = (msg) => { write(`error-${tag}.txt`, String(msg)); app.exit(2); };
setTimeout(() => fail('timed out after 40 minutes'), 40 * 60 * 1000);

protocol.registerSchemesAsPrivileged([{ scheme: 'bench', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

app.whenReady().then(async () => {
  protocol.handle('bench', (req) => {
    const u = new URL(req.url);
    const p = path.normalize(path.join(__dirname, decodeURIComponent(u.pathname)));
    if (!p.startsWith(__dirname)) return new Response('no', { status: 403 });
    return net.fetch(pathToFileURL(p).toString());
  });
  const info = await app.getGPUInfo('complete').catch(() => ({}));
  const win = new BrowserWindow({ show: false, width: 520, height: 360, title: 'AlmostCAD render test', backgroundColor: '#1d2733', webPreferences: { backgroundThrottling: false } });
  if (!args.includes('--hidden')) win.showInactive();
  const consoleLines = [];
  win.webContents.on('console-message', (e) => { const m = e.message ?? e; consoleLines.push(String(m)); });
  win.webContents.on('render-process-gone', (_e, d) => fail(`renderer gone: ${JSON.stringify(d)}`));
  await win.loadURL('bench://kit/bench.html');
  for (let i = 0; i < 200; i++) {
    if (await win.webContents.executeJavaScript('!!window.benchReady')) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'bench-config.json'), 'utf8'));
  if (args.includes('--quick')) Object.assign(cfg, { seconds1080: 6, seconds4k: 3, scenes: cfg.scenes.slice(0, 2) });
  if (cloud) Object.assign(cfg, { allowFallback: true, w: 160, h: 90, seconds1080: 30, seconds4k: 0, denoiseSamples: 1, scenes: cfg.scenes.slice(0, 1), traps: !args.includes('--no-traps'), small: true });
  if (args.includes('--no-denoise')) cfg.denoiseScene = null;
  if (args.includes('--no-traps')) cfg.traps = false;
  if (flag('scenes', null)) cfg.scenes = cfg.scenes.slice(0, Number(flag('scenes')));
  const res = await win.webContents.executeJavaScript(`runBench(${JSON.stringify(cfg)})`);
  res.electron = { electron: process.versions.electron, chrome: process.versions.chrome, args };
  res.gpuDevices = info.gpuDevice || [];
  for (const [k, v] of Object.entries(res.images || {})) write(`${tag}-${k}.jpg`, Buffer.from(String(v).split(',')[1] || '', 'base64'));
  delete res.images;
  res.console = consoleLines.slice(-200);
  write(`results-${tag}.json`, JSON.stringify(res, null, 2));
  app.exit(0);
}).catch((e) => fail(e && e.stack || e));
