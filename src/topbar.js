// Top bar: one Menu dropdown (data source, refresh, updates, help) so the window controls always fit,
// and on narrow windows the tabs fold into a single dropdown showing the current tab.
const $ = (s) => document.querySelector(s);

function closeAll(except) {
  for (const [btn, panel] of [[$('#btn-menu'), $('#tb-menu')], [$('#tab-dd'), $('#tabs')]]) {
    if (panel === except) continue;
    if (panel.id === 'tabs') panel.classList.remove('open'); else panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  }
}

const MENU_PAGES = { objects: 'Compare', compare: 'NASA vs ESA', accuracy: 'Accuracy', units: 'Units', about: 'About' };
export function syncTabMenu(tab) {
  const b = document.querySelector(`#tabs button[data-tab="${tab}"]`);
  $('#tab-dd-label').textContent = b ? b.textContent : (MENU_PAGES[tab] || tab);
}

export function initTopbar() {
  const menuBtn = $('#btn-menu'), menu = $('#tb-menu'), ddBtn = $('#tab-dd'), tabs = $('#tabs');

  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.hidden; closeAll(); menu.hidden = !open; menuBtn.setAttribute('aria-expanded', String(open));
  });
  // Every item does its own job; the menu just closes afterwards.
  menu.addEventListener('click', (e) => { if (e.target.closest('button')) { menu.hidden = true; menuBtn.setAttribute('aria-expanded', 'false'); } });

  ddBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = !tabs.classList.contains('open'); closeAll(); tabs.classList.toggle('open', open); ddBtn.setAttribute('aria-expanded', String(open));
  });
  tabs.addEventListener('click', (e) => { if (e.target.closest('button')) { tabs.classList.remove('open'); ddBtn.setAttribute('aria-expanded', 'false'); } });

  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#tb-menu, #btn-menu, #tabs, #tab-dd')) closeAll(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });
  window.addEventListener('blur', () => closeAll());

  // Show the "update available" dot on the Menu button too.
  const ver = $('#btn-version');
  const sync = () => menuBtn.classList.toggle('has-update', ver.classList.contains('has-update'));
  new MutationObserver(sync).observe(ver, { attributes: true, attributeFilter: ['class'] });
  sync();
  const active = document.querySelector('#tabs button.active');
  if (active) syncTabMenu(active.dataset.tab);
}
