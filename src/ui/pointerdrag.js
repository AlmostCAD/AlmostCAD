// A press followed on the window until it ends (0.112 code review): pointerup lets it go; a pointercancel (the press
// taken over, its capture lost) or the window losing focus (Alt+Tab mid-drag) ends it too, so a drag or a pan never
// stays stuck on; an end that fails (an async drop that throws) is said in a toast instead of failing silently.
import { toast } from './dom.js';

/**
 * followPointer({ move(ev), up(ev), cancel(ev), onError(err) }, target = window) -> stop(). up / cancel run at most once
 * between them; listeners are removed before either runs. Without `cancel` a lost press ends like a let-go without a
 * place (up is not called).
 */
export function followPointer({ move = () => {}, up = () => {}, cancel = () => {}, onError = sayError } = {}, target = globalThis.window) {
  let done = false;
  const finish = (fn, ev) => {
    if (done) return;
    done = true;
    stop();
    let r;
    try { r = fn(ev); } catch (err) { onError(err); return; }
    if (r && typeof r.then === 'function') r.then(undefined, onError);
  };
  const onMove = (ev) => { if (!done) move(ev); };
  const onUp = (ev) => finish(up, ev);
  const onCancel = (ev) => finish(cancel, ev);
  function stop() {
    target.removeEventListener('pointermove', onMove);
    target.removeEventListener('pointerup', onUp);
    target.removeEventListener('pointercancel', onCancel);
    target.removeEventListener('blur', onCancel);
  }
  target.addEventListener('pointermove', onMove);
  target.addEventListener('pointerup', onUp);
  target.addEventListener('pointercancel', onCancel);
  target.addEventListener('blur', onCancel);
  return () => { done = true; stop(); };
}

function sayError(err) {
  console.error(err);
  toast(String(err?.message || err), 'error');
}
