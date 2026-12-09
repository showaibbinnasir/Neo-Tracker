// Custom space-themed title bar: window controls, app menu, drag region behaviour.
export function initTitlebar() {
  const api = window.neoApi && window.neoApi.win;
  const ctrls = document.getElementById('win-ctrls');
  const bar = document.getElementById('topbar');
  if (!api) return; // browser preview: no window to control
  ctrls.hidden = false;
  document.body.classList.add('frameless');

  const min = document.getElementById('wc-min');
  const max = document.getElementById('wc-max');
  const close = document.getElementById('wc-close');

  const setState = (s) => {
    document.body.classList.toggle('maximized', !!s.maximized);
    document.body.classList.toggle('blurred', s.focused === false);
    max.dataset.tip = s.maximized ? 'Restore' : 'Maximize';
    max.setAttribute('aria-label', max.dataset.tip);
  };
  api.state().then(setState);
  api.onState(setState);

  // Each control plays its animation, then acts.
  min.addEventListener('click', () => { pulse(min); setTimeout(() => api.minimize(), 260); });
  max.addEventListener('click', () => { pulse(max); api.toggleMax(); });
  close.addEventListener('click', () => {
    close.classList.add('nova');
    setTimeout(() => api.close(), 380);
  });

  // Brand button opens the app menu (File / View / Help) under it.
  const brand = document.getElementById('btn-appmenu');
  brand.addEventListener('click', () => { const r = brand.getBoundingClientRect(); api.menu(r.left, r.bottom + 4); });

  // Cursor-following glow across the title bar.
  bar.addEventListener('pointermove', (e) => {
    const r = bar.getBoundingClientRect();
    bar.style.setProperty('--mx', `${e.clientX - r.left}px`);
  });
}

function pulse(el) {
  el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
}
