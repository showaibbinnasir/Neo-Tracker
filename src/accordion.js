// Collapsible 3D panels: each panel (data-acc on .acc) and each section (data-acc on .acc-sec) opens and
// closes from its header; the state is remembered per panel.
const KEY = 'neo.acc';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (_) { saved = {}; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (_) { /* storage unavailable */ } };

function setOpen(el, open) {
  el.classList.toggle('open', open);
  const head = el.querySelector(':scope > .acc-head, :scope > .acc-sub');
  if (head) head.setAttribute('aria-expanded', String(open));
  saved[el.dataset.acc] = open; save();
}

export function initAccordions(root = document) {
  for (const el of root.querySelectorAll('.acc[data-acc], .acc-sec[data-acc]')) {
    if (el.dataset.acc in saved) setOpen(el, saved[el.dataset.acc]);
    const head = el.querySelector(':scope > .acc-head, :scope > .acc-sub');
    head.addEventListener('click', () => setOpen(el, !el.classList.contains('open')));
  }
}

// H: fold both 3D panels away (or bring them back) to see the whole scene.
export function togglePanels() {
  const panels = [...document.querySelectorAll('#tab-3d .acc[data-acc]')];
  const anyOpen = panels.some((p) => p.classList.contains('open'));
  panels.forEach((p) => setOpen(p, !anyOpen));
}
