'use strict';
/**
 * Preload of the small prompt dialog (app://jdcad/prompt.html) that stands in for window.prompt() in the JDuctCAM tab:
 * `window.jdprompt.args()` -> {message, value, title}; `window.jdprompt.done(text | null)` closes it with the answer;
 * `window.jdprompt.fit(height)` makes the dialog as tall as its message needs.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jdprompt', {
  args: () => ipcRenderer.invoke('prompt:args'),
  done: (value) => ipcRenderer.send('prompt:done', typeof value === 'string' ? value : null),
  fit: (height) => ipcRenderer.send('prompt:fit', Number(height) || 0),
});
