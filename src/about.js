// About tab: 1) what the app is, 2) credits for every data source, algorithm and library, 3) the developer.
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

const FEATURES = [
  ['📋', 'Data', 'Every asteroid and comet passing near Earth, with time, distance, speed, size, orbit and sky position.'],
  ['🪐', '3D View', 'The pass at true scale: Earth, Moon and Sun lighting, with Earth, Chase and Cockpit cameras and a timeline.'],
  ['🗺️', 'Path Map', 'The paths of all loaded objects around Earth from the top, side or front.'],
  ['📊', 'Pattern Study', 'Tests a year of close passes against chance: Moon phase, month, distance, size, warning time and orbit type.'],
  ['🌍', 'NASA or ESA', 'Switch every feature between NASA/JPL and ESA NEO Coordination Centre data from the top bar.'],
  ['⚖', 'Compare objects', 'Search any two asteroids or comets, or send them from the list, and compare sizes, orbits, close approaches and risk side by side.'],
  ['⇄', 'NASA vs ESA', 'Compare both agencies across close approaches, orbits, physical data, impact risk and paths, with an overall summary.'],
  ['📷', 'Photos', 'Save a captioned picture of the 3D View, stamped with the moment shown in the pass.'],
  ['🎯', 'Accuracy', 'Checks every number the app calculates itself against NASA/JPL, with the measured error of each part.'],
  ['🎲', 'Uncertainty & risk', 'Monte Carlo of each orbit\'s uncertainty on the target plane, checked against JPL, plus JPL Sentry impact risk.'],
  ['📦', 'Research export', 'One folder with results, methods, BibTeX, and every JPL response used, with checksums.'],
  ['🔔', 'Alerts', 'Windows notifications for new close passes, revisions and 24 h / 1 h reminders. Keeps watching from the tray.'],
  ['📐', 'Units', 'Every unit, short form, constant and formula the app uses, worked through for the selected object.'],
  ['🔄', 'Always current', 'Live NASA/JPL data, cached for offline use, with in-app updates from GitHub Releases.'],
  ['💡', 'Hover to learn', 'Point at any dotted term (LD, au, PHA…) to see what it means.'],
];

const CREDITS = [
  ['Data & APIs', [
    ['NASA / JPL Center for Near-Earth Object Studies (CNEOS)', 'Close-approach list, distances, speeds and uncertainties.', 'https://cneos.jpl.nasa.gov/'],
    ['JPL SBDB Close-Approach Data API (CAD)', 'The list in the sidebar.', 'https://ssd-api.jpl.nasa.gov/doc/cad.html'],
    ['JPL Small-Body Database API (SBDB)', 'Orbits and physical data for each object.', 'https://ssd-api.jpl.nasa.gov/doc/sbdb.html'],
    ['JPL SBDB Query API', 'Orbits of many objects at once and population counts (Pattern Study).', 'https://ssd-api.jpl.nasa.gov/doc/sbdb_query.html'],
    ['JPL Sentry API', 'Impact-risk status, probability, Palermo and Torino ratings.', 'https://ssd-api.jpl.nasa.gov/doc/sentry.html'],
    ['ESA NEO Coordination Centre (NEOCC)', 'The alternative data source: close-approach lists, orbits with covariance, physical properties, risk list, ephemerides and the NEA catalogue (Aegis system).', 'https://neo.ssa.esa.int/computer-access'],
    ['JPL Horizons API', 'Position and velocity vectors for each pass (3D view and path map).', 'https://ssd-api.jpl.nasa.gov/doc/horizons.html'],
    ['GitHub Releases API', 'Checks for app updates.', 'https://docs.github.com/en/rest/releases'],
  ]],
  ['Science & algorithms', [
    ['E. M. Standish (JPL): Keplerian elements for approximate planet positions', 'Earth\'s orbit and the Sun\'s direction.', 'https://ssd.jpl.nasa.gov/planets/approx_pos.html'],
    ['Paul Schlyter: "How to compute planetary positions"', 'The Moon\'s position, with its main perturbations.', 'https://stjarnhimlen.se/comp/ppcomp.html'],
    ['Asteroid size–brightness relation, D = 1329/√p × 10^(−H/5)', 'Size estimates when no diameter is measured (Fowler & Chillemi 1992; Pravec & Harris 2007).', ''],
    ['IAU sidereal-time and obliquity conventions (J2000)', 'Earth\'s rotation and axial tilt in the 3D view.', ''],
  ]],
  ['Software', [
    ['Electron', 'Desktop app framework (MIT licence).', 'https://www.electronjs.org/'],
    ['three.js', '3D rendering, OrbitControls, OBJ loader, bloom and post-processing passes (MIT licence).', 'https://threejs.org/'],
    ['electron-builder & electron-updater', 'Windows installer, packaging and in-app updates (MIT licence).', 'https://www.electron.build/'],
    ['GitHub Actions', 'Automated tests, builds and releases.', 'https://github.com/features/actions'],
    ['Rajdhani (Indian Type Foundry) and Share Tech Mono (Carrois Type Design)', 'Interface fonts, SIL Open Font License 1.1, bundled via Fontsource.', 'https://fontsource.org/'],
  ]],
  ['The night sky', [
    ['XHIP: An Extended Hipparcos Compilation (Anderson & Francis 2012)', 'Positions, magnitudes and colours of the 41,411 stars to magnitude 8 (VizieR V/137D, from ESA\'s Hipparcos mission).', 'https://cdsarc.cds.unistra.fr/viz-bin/cat/V/137D'],
    ['IAU constellation figures and names', 'Constellation lines and labels, as compiled in d3-celestial.', 'https://www.iau.org/public/themes/constellations/'],
    ['Deep Star Maps 2020: NASA/Goddard Space Flight Center Scientific Visualization Studio', 'The Milky Way image: the galactic core, dust lanes, star clouds and Magellanic Clouds (Ernie Wright, SVS 4851). The app removes the stars it draws itself.', 'https://svs.gsfc.nasa.gov/4851'],
    ['ESA/Gaia/DPAC, Gaia Data Release 2', 'The 1.7 billion stars that the Milky Way image is plotted from (CC BY-SA 3.0 IGO).', 'https://www.cosmos.esa.int/web/gaia/dr2'],
    ['Milky Way Outline Catalog, Jose R. Vieira', 'Milky Way shape used on the launch screen and as a fallback.', 'http://www.skymap.com/milkyway_cat.htm'],
    ['d3-celestial data, © 2015 Olaf Frohn', 'Source of the star, name, constellation and Milky Way files (BSD 3-Clause licence; full text in assets/sky).', 'https://github.com/ofrohn/d3-celestial'],
    ['Ballesteros (2012), "New insights into black bodies"', 'Star colour temperature from the B–V colour index.', 'https://arxiv.org/abs/1201.1809'],
  ]],
  ['Imagery', [
    ['Earth day, night-lights, terrain, ocean and cloud maps: Solar System Scope', 'CC BY 4.0, based on NASA elevation and imagery data (Blue Marble). Resized and packed as distributed with the three.js examples.', 'https://www.solarsystemscope.com/textures/'],
    ['Moon texture', 'From the three.js example assets (MIT-licensed repository).', 'https://github.com/mrdoob/three.js/tree/dev/examples/textures/planets'],
  ]],
];

const ICONS = {
  globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  gh: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.4 1.1 2.9.8.1-.7.4-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.6 9.6 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9V21c0 .3.2.6.7.5A10 10 0 0 0 12 2z"/></svg>',
  in: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 10v7M8 7v.01M12 17v-4a2 2 0 0 1 4 0v4M12 10v7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 6.5 12 13l8.5-6.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
};

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export async function renderAbout(el) {
  let version = '';
  try { version = (await window.neoApi.update.info()).version; } catch (_) { /* browser preview */ }
  const d = DEV;
  el.innerHTML = `
    <div class="ab-wrap">
      <nav class="u-nav"><a href="#ab-overview">Overview</a><a href="#ab-credits">Credits</a><a href="#ab-dev">Developer</a></nav>

      <section id="ab-overview" class="ab-hero">
        <span class="logo big"></span>
        <div>
          <h1>NEO Tracker ${version ? `<span class="muted ver-tag">v${esc(version)}</span>` : ''}</h1>
          <p class="lead">A desktop companion for the asteroids and comets that pass close to Earth. It pulls the latest data from NASA/JPL and shows every pass at true scale: as numbers, as a 3D fly-by and on a map.</p>
          <div class="quick"><b>Quick start:</b> <span>1</span> pick an object in the list <span>2</span> open <b>3D View</b> and press ▶ <span>3</span> try the <b>Cockpit</b> camera</div>
        </div>
      </section>
      <div class="feat">${FEATURES.map(([i, t, s]) => `<div class="feat-card"><div class="fi">${i}</div><b>${esc(t)}</b><p>${esc(s)}</p></div>`).join('')}</div>

      <section id="ab-credits">
        <h2>Credits</h2>
        ${CREDITS.map(([group, items]) => `
          <div class="cr-group"><h3>${esc(group)}</h3>
            ${items.map(([n, s, u]) => `<div class="cr"><div><b>${esc(n)}</b><span>${esc(s)}</span></div>${u ? `<a href="${esc(u)}" target="_blank" title="${esc(u)}">↗</a>` : ''}</div>`).join('')}
          </div>`).join('')}
        <p class="note">Data courtesy of NASA/JPL-Caltech. NEO Tracker is an independent project. It is not affiliated with or endorsed by NASA, JPL or Caltech. Close-approach figures are JPL's; anything the app estimates (sizes from brightness, fallback paths) is labelled in the app.</p>
      </section>

      <section id="ab-dev" class="dev">
        <h2>Developer</h2>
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
      </section>
    </div>`;
  el.querySelectorAll('.u-nav a').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault(); const t = el.querySelector(a.getAttribute('href'));
    if (t) el.scrollTo({ top: t.offsetTop - 50, behavior: 'smooth' });
  }));
}
