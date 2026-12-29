// Opening animation. The movement is all CSS; this only skips or removes it.
(() => {
  const seen = () => {
    try {
      if (sessionStorage.getItem('golf-scorecard.opened')) return true;
      sessionStorage.setItem('golf-scorecard.opened', '1');
    } catch { /* storage blocked: just play it */ }
    return false;
  };
  if (seen() || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.documentElement.classList.add('no-splash');
  }
  addEventListener('DOMContentLoaded', () => {
    const splash = document.getElementById('splash');
    splash.addEventListener('click', () => splash.remove());
    splash.addEventListener('animationend', e => { if (e.target === splash) splash.remove(); });
  });
})();
