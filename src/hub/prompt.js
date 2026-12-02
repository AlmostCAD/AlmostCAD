// The prompt window's script (a file of its own since 0.112: the hub's pages run under a Content Security Policy
// that allows no inline script, electron/hub.cjs PAGE_CSP).
// JDcad's theme setting reaches every window as prefers-color-scheme
const mq = window.matchMedia('(prefers-color-scheme: light)');
const applyTheme = () => { document.documentElement.dataset.theme = mq.matches ? 'light' : 'dark'; };
applyTheme();
mq.addEventListener('change', applyTheme);
const f = document.getElementById('f'), v = document.getElementById('v');
let kind = 'prompt';
window.jdprompt.args().then((a) => {
  kind = a.kind || 'prompt';
  document.getElementById('m').textContent = a.message || '';
  if (kind === 'prompt') {
    v.value = a.value || '';
    v.focus();
    v.select();
  } else {
    v.remove(); // confirm / alert: the message and the buttons
    if (kind === 'alert') document.getElementById('c').remove();
    f.querySelector('.btn.primary').focus();
  }
  window.jdprompt.fit(document.getElementById('f').scrollHeight); // as tall as the question needs
});
f.onsubmit = (e) => { e.preventDefault(); window.jdprompt.done(kind === 'prompt' ? v.value : ''); };
document.getElementById('c').onclick = () => window.jdprompt.done(null);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.jdprompt.done(null); });
