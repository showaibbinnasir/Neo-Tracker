// Hover explanations for units and short forms, everywhere in the app.
// annotate(root) wraps known terms in <abbr class="term" data-term="…">; one floating tooltip shows them.

export const TERMS = {
  LD: ['Lunar Distance', 'Average Earth–Moon distance: 384,400 km.'],
  au: ['Astronomical Unit', 'Average Earth–Sun distance: 149,597,870.7 km.'],
  'km/s': ['kilometres per second', 'Speed. Multiply by 3,600 for km/h.'],
  'km/h': ['kilometres per hour', 'Speed. 1 km/s = 3,600 km/h.'],
  'M km': ['million kilometres', '1 M km = 1,000,000 km ≈ 2.6 LD.'],
  km: ['kilometre', '1,000 metres.'],
  H: ['Absolute magnitude', 'How bright the object would be at a standard distance. Lower H = brighter, usually bigger.'],
  PHA: ['Potentially Hazardous Asteroid', 'Orbit comes within 0.05 au of Earth\'s orbit and H ≤ 22 (about 140 m or larger). A watch label, not an impact prediction.'],
  NEO: ['Near-Earth Object', 'Asteroid or comet whose closest point to the Sun is under 1.3 au.'],
  MOID: ['Minimum Orbit Intersection Distance', 'Closest possible distance between this orbit and Earth\'s orbit.'],
  TDB: ['Barycentric Dynamical Time', 'JPL\'s time scale, about 69 s ahead of UTC.'],
  UTC: ['Coordinated Universal Time', 'Clock time at Greenwich (UK winter time).'],
  JD: ['Julian Date', 'Days counted continuously since 4713 BC. JD 2451545.0 = 1 Jan 2000, 12:00.'],
  RA: ['Right Ascension', 'Sky "longitude" along the celestial equator, in hours (0–24 h).'],
  Dec: ['Declination', 'Sky "latitude": degrees north (+) or south (−) of the celestial equator.'],
  'v∞': ['Velocity at infinity', 'Speed relative to Earth without Earth\'s gravity pulling it in.'],
  '3σ': ['Three sigma', 'Uncertainty range: about 99.7 % sure the true value is inside it.'],
  CAD: ['Close-Approach Data', 'JPL\'s list of close passes (time, distance, speed).'],
  SBDB: ['Small-Body Database', 'JPL\'s database of asteroid and comet orbits and physical data.'],
  JPL: ['Jet Propulsion Laboratory', 'NASA centre (run by Caltech) that computes these orbits.'],
  NASA: ['National Aeronautics and Space Administration', 'US space agency.'],
  CNEOS: ['Center for Near-Earth Object Studies', 'JPL group that computes NEO orbits and close approaches.'],
  Horizons: ['JPL Horizons', 'JPL\'s high-precision ephemeris service; gives position & velocity vectors.'],
  ICRF: ['International Celestial Reference Frame', 'Standard fixed frame of reference, aligned with J2000.'],
  J2000: ['Epoch J2000', '1 Jan 2000 12:00 TT — fixes the orientation of the coordinate axes.'],
  GMST: ['Greenwich Mean Sidereal Time', 'Earth\'s rotation angle relative to the stars.'],
  Apollo: ['Apollo asteroid', 'Earth-crossing orbit, larger than Earth\'s (a > 1 au, q < 1.017 au).'],
  Aten: ['Aten asteroid', 'Earth-crossing orbit, smaller than Earth\'s (a < 1 au, Q > 0.983 au).'],
  Amor: ['Amor asteroid', 'Comes close from outside but does not cross Earth\'s orbit (1.017 < q < 1.3 au).'],
  Atira: ['Atira asteroid', 'Orbit entirely inside Earth\'s (Q < 0.983 au).'],
  APO: ['Apollo (class code)', 'Earth-crossing; a > 1 au.'],
  ATE: ['Aten (class code)', 'Earth-crossing; a < 1 au.'],
  AMO: ['Amor (class code)', 'Approaches from outside Earth\'s orbit.'],
  IEO: ['Atira (class code)', 'Orbit inside Earth\'s.'],
  DEMO: ['Demo data', 'Synthetic objects shown when NASA/JPL can\'t be reached. Not real.'],
  // Orbital elements (explicit only, via data-term="el:…")
  'el:e': ['e — Eccentricity', 'Orbit shape: 0 = circle, 0–1 = ellipse, ≥ 1 = open.'],
  'el:a': ['a — Semi-major axis', 'Half the longest diameter of the orbit, in au.'],
  'el:q': ['q — Perihelion distance', 'Closest distance to the Sun, in au.'],
  'el:ad': ['Q — Aphelion distance', 'Farthest distance from the Sun, in au.'],
  'el:i': ['i — Inclination', 'Tilt of the orbit against Earth\'s orbital plane.'],
  'el:om': ['Ω — Longitude of ascending node', 'Where the orbit crosses Earth\'s plane going north.'],
  'el:w': ['ω — Argument of perihelion', 'Angle from that crossing to the point nearest the Sun.'],
  'el:ma': ['M — Mean anomaly', 'Position along the orbit at the epoch, as a steadily growing angle.'],
  'el:tp': ['tp — Time of perihelion', 'When the object is nearest the Sun (JD).'],
  'Palermo': ['Palermo Technical Impact Hazard Scale', 'Compares an impact\'s chance with the background risk from all asteroids over the same time. Below −2: no concern; −2 to 0: worth watching; above 0: more risky than the background.'],
  'Torino': ['Torino Impact Hazard Scale', '0 to 10 public scale combining impact chance and energy. 0: no hazard; 1: normal, nothing to worry about; 8–10: certain collision.'],
  'Modified Target Plane': ['Modified Target Plane', 'A flat plane through Earth\'s centre, square to the asteroid\'s path at closest approach. Where each possible orbit crosses it shows how the uncertainty spreads around Earth.'],
  'Monte Carlo': ['Monte Carlo', 'Repeating a calculation thousands of times with inputs drawn at random within their measured uncertainty, to see the range of outcomes.'],
  'covariance': ['Covariance', 'JPL\'s measure of how uncertain each orbit element is and how the uncertainties are linked, from the fit to all observations.'],
  'χ²': ['Chi-squared test', 'Measures how far the counts are from what chance predicts. The p-value is the chance of a gap this big if there were no real pattern; under 0.05 counts as a real pattern.'],
  'KS test': ['Kolmogorov–Smirnov test', 'Compares a whole spread of values with a predicted spread. A small p-value means they really differ.'],
  'new Moon': ['New Moon', 'The Moon is near the Sun in the sky, so nights are dark. At full Moon the sky is bright all night.'],
  'el:per': ['P — Orbital period', 'Time for one orbit, in days.'],
  'el:n': ['n — Mean motion', 'Average angular speed, degrees per day.'],
};

// Auto-detected terms (case-sensitive). Longer first so "km/s" wins over "km".
const AUTO = ['km/s', 'km/h', 'M km', 'CNEOS', 'Horizons', 'J2000', 'ICRF', 'GMST', 'SBDB', 'MOID', 'NASA', 'DEMO', 'Apollo', 'Aten', 'Amor', 'Atira',
  'PHA', 'NEO', 'TDB', 'UTC', 'CAD', 'JPL', 'APO', 'ATE', 'AMO', 'IEO', 'LD', 'au', 'JD', 'RA', 'Dec', 'v∞', '3σ', 'H'];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const RX = new RegExp(`(?<![\\w\\-/])(${AUTO.map(esc).join('|')})(?![\\w\\-])`, 'g');
const SKIP = new Set(['SCRIPT', 'STYLE', 'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'ABBR', 'CANVAS', 'SVG', 'svg', 'CODE', 'PRE', 'H1', 'BUTTON']);

export function annotate(root) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      for (let p = n.parentElement; p && p !== root.parentElement; p = p.parentElement) {
        if (SKIP.has(p.tagName) || p.classList.contains('no-terms') || p.hasAttribute('data-term')) return NodeFilter.FILTER_REJECT;
      }
      RX.lastIndex = 0;
      return RX.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const text = n.nodeValue; const frag = document.createDocumentFragment();
    let last = 0; RX.lastIndex = 0; let m;
    while ((m = RX.exec(text))) {
      // "H" only as a magnitude: followed by =, a space+digit, or end — avoids stray capital letters.
      if (m[1] === 'H' && !/^(\s*=|\s+\d|$|\))/.test(text.slice(m.index + 1))) continue;
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      const ab = document.createElement('abbr'); ab.className = 'term'; ab.dataset.term = m[1]; ab.textContent = m[1];
      frag.appendChild(ab); last = m.index + m[1].length;
    }
    if (last === 0) continue;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    n.parentNode.replaceChild(frag, n);
  }
}

// Keep containers annotated as they re-render.
export function watch(selectors) {
  let queued = new Set(); let scheduled = false; let busy = false;
  const run = () => { scheduled = false; busy = true; for (const el of queued) annotate(el); queued = new Set(); busy = false; };
  const obs = new MutationObserver((muts) => {
    if (busy) return;
    for (const m of muts) { const el = m.target.nodeType === 1 ? m.target : m.target.parentElement; if (el) queued.add(el.closest(selectors.join(',')) || el); }
    if (!scheduled) { scheduled = true; requestAnimationFrame(run); }
  });
  for (const s of selectors) for (const el of document.querySelectorAll(s)) { annotate(el); obs.observe(el, { childList: true, subtree: true, characterData: true }); }
}

// One tooltip for the whole app. Works for <abbr data-term>, any [data-term], and [data-tip] (free text).
export function initTooltips() {
  const tip = document.createElement('div'); tip.className = 'tooltip'; tip.hidden = true; document.body.appendChild(tip);
  let current = null;
  const show = (el, x, y) => {
    if (el !== current) {
      current = el;
      const key = el.dataset.term;
      if (key && TERMS[key]) {
        const [full, desc] = TERMS[key];
        tip.innerHTML = `<b>${key.startsWith('el:') ? '' : `<span class="tt-key">${escHtml(key)}</span>`}${escHtml(full)}</b><span>${escHtml(desc)}</span>`;
      } else if (el.dataset.tipText) tip.innerHTML = `<span>${escHtml(el.dataset.tipText)}</span>`;
      else { hide(); return; }
      tip.hidden = false;
    }
    const r = tip.getBoundingClientRect(); const pad = 14;
    let left = x + pad, top = y + pad;
    if (left + r.width > innerWidth - 8) left = x - r.width - pad;
    if (top + r.height > innerHeight - 8) top = y - r.height - pad;
    tip.style.transform = `translate(${Math.max(8, left)}px, ${Math.max(8, top)}px)`;
  };
  const hide = () => { current = null; tip.hidden = true; };
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest && e.target.closest('[data-term], [data-tip-text]');
    if (el) show(el, e.clientX, e.clientY); else if (current) hide();
  }, { passive: true });
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', hide, true);
  document.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);
}

const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
