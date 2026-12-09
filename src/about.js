// "About" dialog: the app, and a short profile of the developer.
const DEV = {
  name: 'Mohammad Showaib Bin Nasir',
  initials: 'SN',
  role: 'Robotics & Artificial Intelligence Graduate',
  location: 'London, United Kingdom',
  tagline: 'I build intelligent systems where software, robotics and real-world problem solving meet.',
  skills: ['Python', 'C / C++', 'JavaScript', 'Node.js', 'Next.js', 'Machine learning', 'Computer vision', 'Robotics', 'MATLAB', 'Blender', 'Unreal Engine'],
  projects: [
    ['5-DOF ESP32 Robotic Arm', 'Low-cost arm with a web interface and authenticated commands.'],
    ['Tactiva OS', 'Self-built C++ operating environment for an ESP32-S3 touchscreen.'],
    ['City-Scale 3D Solar Digital Twin', 'Estimates rooftop solar potential, starting with London.'],
  ],
  education: [
    ['MSc Robotics and Artificial Intelligence', 'London Metropolitan University · 2025–2026'],
    ['BSc (Hons.) Computer Science and Engineering', 'BGC Trust University Bangladesh · 2019–2023'],
  ],
  links: [
    ['Website', 'https://www.showaibbinnasir.site', 'globe'],
    ['GitHub', 'https://github.com/showaibbinnasir', 'gh'],
    ['LinkedIn', 'https://linkedin.com/in/showaib-bin-nasir-7381491a3', 'in'],
    ['Email', 'mailto:showaibbin.nasir1@gmail.com', 'mail'],
  ],
};

const ICONS = {
  globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  gh: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.4 1.1 2.9.8.1-.7.4-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.6 9.6 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9V21c0 .3.2.6.7.5A10 10 0 0 0 12 2z"/></svg>',
  in: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 10v7M8 7v.01M12 17v-4a2 2 0 0 1 4 0v4M12 10v7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 6.5 12 13l8.5-6.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
};

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function initAbout() {
  const modal = document.getElementById('about');
  const open = async () => {
    let version = '';
    try { version = (await window.neoApi.update.info()).version; } catch (_) { /* browser preview */ }
    render(modal, version);
    modal.hidden = false;
    requestAnimationFrame(() => modal.classList.add('show'));
  };
  const close = () => { modal.classList.remove('show'); setTimeout(() => { modal.hidden = true; }, 220); };
  document.getElementById('btn-about').addEventListener('click', open);
  if (window.neoApi && window.neoApi.onAboutOpen) window.neoApi.onAboutOpen(open);
  modal.addEventListener('pointerdown', (e) => { if (e.target === modal) close(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });
  modal.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
}

function render(el, version) {
  const d = DEV;
  el.innerHTML = `
    <div class="about-card" role="dialog" aria-label="About">
      <button class="about-x" data-close title="Close (Esc)">×</button>
      <div class="about-app">
        <span class="logo big"></span>
        <div>
          <h2>NEO Tracker ${version ? `<span class="muted">v${esc(version)}</span>` : ''}</h2>
          <p>Tracks asteroids and comets passing close to Earth and shows each pass at true scale, in 3D and on a path map.</p>
          <p class="muted small">Data: NASA/JPL Close-Approach Data, Small-Body Database and Horizons. Earth &amp; Moon textures: three.js examples. MIT licence ·
            <a href="https://github.com/showaibbinnasir/Neo-Tracker" target="_blank">Source on GitHub ↗</a></p>
        </div>
      </div>

      <div class="dev">
        <div class="dev-head">
          <div class="dev-avatar"><span>${esc(d.initials)}</span><i class="orbit"><b></b></i></div>
          <div>
            <div class="dev-kicker">Designed &amp; developed by</div>
            <h3>${esc(d.name)}</h3>
            <div class="dev-role">${esc(d.role)} · ${esc(d.location)}</div>
          </div>
        </div>
        <blockquote>“${esc(d.tagline)}”</blockquote>
        <div class="chips">${d.skills.map((s) => `<span>${esc(s)}</span>`).join('')}</div>
        <div class="dev-cols">
          <div><h4>Projects</h4>${d.projects.map(([n, t]) => `<div class="li"><b>${esc(n)}</b><span>${esc(t)}</span></div>`).join('')}</div>
          <div><h4>Education</h4>${d.education.map(([n, t]) => `<div class="li"><b>${esc(n)}</b><span>${esc(t)}</span></div>`).join('')}</div>
        </div>
        <div class="dev-links">${d.links.map(([n, u, i]) => `<a href="${esc(u)}" target="_blank" class="dl">${ICONS[i]}<span>${esc(n)}</span></a>`).join('')}</div>
      </div>
    </div>`;
}
