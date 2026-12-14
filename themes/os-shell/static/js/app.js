// OS Shell — Minimal interactivity
(function () {
  'use strict';

  // Clock
  function updateClock() {
    var el = document.getElementById('menubar-clock');
    if (!el) return;
    var now = new Date();
    var h = now.getHours();
    var m = String(now.getMinutes()).padStart(2, '0');
    var period = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    el.textContent = h + ':' + m + ' ' + period;
  }
  updateClock();
  setInterval(updateClock, 30000);

  const toggle = document.getElementById('explorer-toggle');
  const explorer = document.getElementById('file-explorer');
  const mobile = matchMedia('(max-width: 768px)');
  function setCollapsed(collapsed) {
    explorer.classList.toggle('collapsed', collapsed);
    toggle.setAttribute('aria-expanded', String(!collapsed));
  }
  function syncSidebar() {
    let collapsed = false;
    try { collapsed = localStorage.getItem('sidebar-collapsed') === 'true'; } catch {}
    setCollapsed(mobile.matches || collapsed);
  }
  syncSidebar();
  mobile.addEventListener('change', syncSidebar);
  toggle.addEventListener('click', () => {
    const collapsed = !explorer.classList.contains('collapsed');
    setCollapsed(collapsed);
    if (!mobile.matches) {
      try { localStorage.setItem('sidebar-collapsed', String(collapsed)); } catch {}
    }
  });
})();

// Native history handles back/forward. Resume explicit visits within this tab.
const viewer = document.querySelector('.doc-content, .home-view, .list-view');
const positionKey = 'reading:' + location.pathname;
window.addEventListener('pagehide', () => {
  if (!viewer) return;
  try {
    sessionStorage.setItem(positionKey, String(viewer.scrollTop));
  } catch { /* Storage may be disabled. */ }
});
window.addEventListener('pageshow', event => {
  if (!viewer || event.persisted || location.hash || performance.getEntriesByType('navigation')[0]?.type !== 'navigate') return;
  try {
    const position = Number(sessionStorage.getItem(positionKey));
    if (position > 0) viewer.scrollTo(0, position);
  } catch { /* Keep native scrolling. */ }
});
