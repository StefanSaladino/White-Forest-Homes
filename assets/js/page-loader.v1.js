/* A visual enhancement only. Navigation and page content work independently. */
(() => {
  if (document.readyState === 'complete' || document.visibilityState === 'hidden') return;
  if (performance.getEntriesByType('navigation')[0]?.type === 'back_forward') return;

  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let panel;
  let exitTimer;
  let finished = false;

  function remove() {
    finished = true;
    clearTimeout(showTimer);
    clearTimeout(safetyTimer);
    clearTimeout(exitTimer);
    panel?.remove();
    listeners.abort();
  }

  function reveal() {
    if (finished) return;
    finished = true;
    if (!panel || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      remove();
      return;
    }
    panel.classList.add('page-loader--leaving');
    panel.addEventListener('transitionend', event => {
      if (event.target === panel && event.propertyName === 'transform') remove();
    }, options);
    exitTimer = setTimeout(remove, 550);
  }

  function show() {
    if (finished || document.readyState === 'complete') return;
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', show, { ...options, once: true });
      return;
    }
    panel = document.createElement('div');
    panel.className = 'page-loader';
    panel.setAttribute('aria-hidden', 'true');
    panel.innerHTML = `
      <div class="page-loader__brand">
        <svg viewBox="500 225 810 805" aria-hidden="true" focusable="false">
          <path class="page-loader__tree page-loader__tree--back" pathLength="1"
            d="M1117 297 1242 452H1157L1264 583H1174L1289 735H1145V858H1090V735H946L1065 583H972L1079 452H994Z"/>
          <path class="page-loader__tree" pathLength="1"
            d="M759 245 930 455H813L957 634H839L994 842H798V1010H721V842H526L686 634H562L705 455H590Z"/>
        </svg>
        <span class="page-loader__wordmark"><img src="assets/images/white-forest-homes-logo-on-green.webp" alt="" width="640" height="689"></span>
      </div>`;
    document.body.append(panel);
    // An unavailable stylesheet must never leave an unstyled SVG in the page.
    if (getComputedStyle(panel).position !== 'fixed') remove();
  }

  const showTimer = setTimeout(show, 200);
  const safetyTimer = setTimeout(reveal, 4000);
  window.addEventListener('load', reveal, options);
  window.addEventListener('pagehide', remove, options);
  window.addEventListener('pageshow', event => { if (event.persisted) remove(); }, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) remove(); }, options);
  for (const type of ['pointerdown', 'keydown', 'wheel']) {
    window.addEventListener(type, remove, { ...options, capture: true, passive: true });
  }
})();
