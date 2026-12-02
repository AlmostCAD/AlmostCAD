'use strict';
/**
 * Preload of the JDuctCAM tab in the JDcad hub. JDuctCAM is a web page from its own Python server; Electron has no
 * window.prompt() (it returns nothing), and JDuctCAM asks for etch text, note text and spec names with it. This puts a
 * real prompt back: the page blocks on a synchronous message while main shows a small JDcad dialog
 * (electron/main.cjs 'jductcam:prompt'). confirm() and alert() go through the same dialog, so all three look like
 * JDcad (in its theme) instead of the operating system's plain message boxes.
 */
const { contextBridge, ipcRenderer, webFrame } = require('electron');

const ask = (kind, message, value) => ipcRenderer.sendSync('jductcam:prompt', { kind, message: String(message ?? ''), value: String(value ?? '') });
contextBridge.exposeInMainWorld('__jdcadAsk', {
  prompt: (message, value) => { const r = ask('prompt', message, value); return typeof r === 'string' ? r : null; },
  confirm: (message) => typeof ask('confirm', message, '') === 'string',
  alert: (message) => { ask('alert', message, ''); },
});
webFrame.executeJavaScript([
  "window.prompt = function (message, value) { return window.__jdcadAsk.prompt(message === undefined ? '' : String(message), value === undefined ? '' : String(value)); };",
  "window.confirm = function (message) { return window.__jdcadAsk.confirm(message === undefined ? '' : String(message)); };",
  "window.alert = function (message) { window.__jdcadAsk.alert(message === undefined ? '' : String(message)); };",
].join('\n')).catch(() => {});
