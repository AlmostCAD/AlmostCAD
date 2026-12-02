// The loading screen's script (a file of its own since 0.112: the hub's pages run under a Content Security Policy
// that allows no inline script, electron/hub.cjs PAGE_CSP).
// main sets the progress (electron/main.cjs splashProgress); the version comes in the address (?v=)
const ver = new URLSearchParams(location.search).get('v');
document.getElementById('splash-ver').textContent = ver ? `AlmostCAD ${ver}` : '';
const bar = document.querySelector('.boot-bar');
window.splashProgress = (text, fraction) => {
  const pct = Math.round(Math.max(0, Math.min(1, Number(fraction) || 0)) * 100);
  bar.firstElementChild.style.width = pct + '%';
  bar.setAttribute('aria-valuenow', String(pct));
  if (text) document.getElementById('splash-msg').textContent = text;
};
window.splashProgress('', 0.04);
