const panel = document.querySelector('.os-window');
const stage = document.querySelector('.stage');
const bar = panel.querySelector('.window-titlebar');
const grip = document.getElementById('grip');
const menu = document.getElementById('workspace');
const toggle = document.getElementById('menu-toggle');
const mini = document.getElementById('mini');
const restore = document.getElementById('restore');
const fit = document.getElementById('fit');
const compact = matchMedia('(max-width: 850px), (max-height: 400px)');
mini.hidden = fit.hidden = false;

function showMenu(open) {
  toggle.setAttribute('aria-expanded', String(open));
  menu.classList.toggle('open', open);
  if (!open) menu.querySelector('details').open = false;
}
toggle.onclick = () => showMenu(!menu.classList.contains('open'));
document.addEventListener('click', event => {
  if (!menu.contains(event.target) && !toggle.contains(event.target)) showMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    if (menu.classList.contains('open')) toggle.focus();
    showMenu(false);
  }
});

function minimize(hidden) {
  panel.hidden = hidden;
  restore.hidden = !hidden;
  (hidden ? restore : mini).focus();
}
mini.onclick = () => minimize(true);
restore.onclick = () => minimize(false);

// Keep the user's rectangle intact while the CSS fit rule fills the stage.
let placement;
function setFit(active) {
  panel.classList.toggle('fitted', active);
  panel.classList.toggle('placed', !active && !!placement);
  panel.removeAttribute('style');
  if (!active && placement) Object.assign(panel.style, placement);
  fit.textContent = active ? 'Restore Size' : 'Fit Window';
}
function toggleFit() {
  if (compact.matches) return;
  if (panel.hidden) minimize(false);
  setFit(!panel.classList.contains('fitted'));
  showMenu(false);
}
fit.onclick = toggleFit;
bar.ondblclick = event => {
  if (!event.target.closest('button, a')) toggleFit();
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
function startDrag(event) {
  if (event.button !== 0 || compact.matches || panel.classList.contains('fitted') ||
      event.target.closest('button, a')) return;
  const handle = event.currentTarget;
  const x = panel.offsetLeft, y = panel.offsetTop;
  const w = panel.offsetWidth, h = panel.offsetHeight;
  const edge = event.clientX - panel.getBoundingClientRect().left;
  handle.setPointerCapture(event.pointerId);
  handle.onpointermove = move => {
    const dx = move.clientX - event.clientX, dy = move.clientY - event.clientY;
    let left = x, top = y, width = w, height = h;
    if (handle === bar) {
      left = clamp(x + dx, 0, stage.clientWidth - w);
      top = clamp(y + dy, 0, stage.clientHeight - h);
    } else {
      height = clamp(h + dy, 220, stage.clientHeight - y);
      if (edge < 27) {
        left = clamp(x + dx, 0, x + w - 360);
        width = x + w - left;
      } else if (edge > w - 27) {
        width = clamp(w + dx, 360, stage.clientWidth - x);
      }
    }
    placement = { left: left+'px', top: top+'px', width: width+'px', height: height+'px' };
    panel.classList.add('placed');
    Object.assign(panel.style, placement);
  };
  handle.onlostpointercapture = () => { handle.onpointermove = null; };
}
bar.onpointerdown = grip.onpointerdown = startDrag;
window.addEventListener('resize', () => {
  placement = null;
  setFit(!compact.matches && panel.classList.contains('fitted'));
  if (compact.matches && panel.hidden) minimize(false);
  showMenu(false);
});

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
