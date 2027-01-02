// Opening animation. The movement is all CSS; this only skips or removes it.
// It also keeps the phone's keyboard shut until you tap a box yourself.
(() => {
  const SETTLE = 400; // ms after the animation, so a double tap to skip it cannot land in a box
  const QUIET = 3000; // ms in which a box that gets the cursor without a tap loses it again

  const seen = () => {
    try {
      if (sessionStorage.getItem('golf-scorecard.opened')) return true;
      sessionStorage.setItem('golf-scorecard.opened', '1');
    } catch { /* storage blocked: just play it */ }
    return false;
  };
  const skip = seen() || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (skip) document.documentElement.classList.add('no-splash');

  // Phones can put the cursor in the first box when the app opens or comes back.
  let quiet = true, timer;
  const hush = () => {
    quiet = true;
    clearTimeout(timer);
    timer = setTimeout(() => { quiet = false; }, QUIET);
  };
  for (const type of ['pointerdown', 'touchstart', 'mousedown', 'keydown']) {
    addEventListener(type, e => { if (!e.target.closest?.('#splash')) quiet = false; }, { capture: true, passive: true });
  }
  addEventListener('focusin', e => {
    if (quiet && e.target.matches?.('input, textarea')) e.target.blur();
  }, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) document.activeElement?.blur?.();
    hush();
  });

  addEventListener('DOMContentLoaded', () => {
    hush();
    if (skip) return;
    const splash = document.getElementById('splash'), app = document.getElementById('app');
    app.inert = true;
    const end = () => {
      splash.remove();
      hush();
      setTimeout(() => { app.inert = false; }, SETTLE);
    };
    splash.addEventListener('click', end);
    splash.addEventListener('animationend', e => { if (e.target === splash) end(); });
  });
})();
