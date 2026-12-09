// "Units" tab: abbreviations, units, constants, and every formula the app uses,
// plus a live worked example for the selected object.
import { AU_KM, LD_KM, EARTH_R, MOON_R, GM_SUN, OBLIQUITY, DEG, nowJd, fmtUtc, fmtDuration, eclToRaDec, fmtRa, fmtDec } from './astro.js';
import { estimateDiameterKm } from './data.js';

const fr = (a, b) => `<span class="frac"><span>${a}</span><span>${b}</span></span>`;
const fx = (s) => `<div class="fx">${s}</div>`;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (x, d = 0) => Number(x).toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });

function card(title, body, used, where = '') {
  return `<div class="f-card"><h3>${title}</h3>${body}${where ? `<p class="where">${where}</p>` : ''}${used ? `<div class="used">Used for: <b>${used}</b></div>` : ''}</div>`;
}

function table(head, rows) {
  return `<table class="u-table"><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
}

// ------------------------------------------------------------------ static content
const ABBR = [
  ['NEO', 'Near-Earth Object', 'An asteroid or comet whose closest point to the Sun (q) is under 1.3 au.'],
  ['PHA', 'Potentially Hazardous Asteroid', 'Earth MOID ≤ 0.05 au and H ≤ 22 (roughly 140 m or larger). A label for watching closely, not a prediction of impact.'],
  ['CA', 'Close Approach', 'The moment the object is nearest to Earth\'s centre during this pass.'],
  ['LD', 'Lunar Distance', 'Average Earth–Moon distance, 384,400 km.'],
  ['au', 'Astronomical Unit', 'Average Earth–Sun distance, 149,597,870.7 km.'],
  ['km/s', 'kilometres per second', 'Speed. × 3,600 = km/h.'],
  ['H', 'Absolute magnitude', 'Brightness the object would have 1 au from both the Sun and the observer. Lower H = brighter, usually bigger.'],
  ['D', 'Diameter', 'Size of the object, in km or m.'],
  ['p', 'Geometric albedo', 'Fraction of sunlight the surface reflects (0.05 = dark like charcoal, 0.25 = bright stone).'],
  ['v<sub>rel</sub>', 'Relative velocity', 'Speed relative to Earth at the moment of closest approach.'],
  ['v<sub>∞</sub>', 'Velocity at infinity', 'The speed it would have relative to Earth without Earth\'s gravity pulling it in.'],
  ['3σ', 'Three sigma', 'Uncertainty range: the true value lies within it with about 99.7 % confidence.'],
  ['MOID', 'Minimum Orbit Intersection Distance', 'Smallest possible distance between the object\'s orbit and Earth\'s orbit (not a prediction for a date).'],
  ['JPL', 'Jet Propulsion Laboratory', 'NASA centre that computes the orbits and runs the APIs this app uses.'],
  ['CAD', 'Close-Approach Data (API)', 'JPL list of approaches: time, distance, speed, H, diameter.'],
  ['SBDB', 'Small-Body Database (API)', 'JPL database of orbits and physical data for asteroids and comets.'],
  ['Horizons', 'JPL Horizons system', 'JPL\'s high-precision ephemeris service. The app asks it for position & velocity vectors.'],
  ['JD', 'Julian Date', 'Continuous day count used in astronomy. JD 2451545.0 = 1 Jan 2000, 12:00.'],
  ['TDB', 'Barycentric Dynamical Time', 'The time scale JPL uses. About 69 s ahead of UTC (the app treats them as equal).'],
  ['UTC', 'Coordinated Universal Time', 'Civil clock time (London winter time = UTC).'],
  ['J2000', 'Epoch 1 Jan 2000 12:00 TT', 'Reference date that fixes the orientation of the coordinate axes.'],
  ['ICRF', 'International Celestial Reference Frame', 'Standard inertial frame, aligned with J2000.'],
  ['X, Y, Z', 'Geocentric ecliptic coordinates', 'Origin at Earth\'s centre. X → vernal equinox, Z → north pole of the ecliptic (Earth\'s orbital plane), Y completes a right-handed set.'],
  ['v<sub>x</sub>, v<sub>y</sub>, v<sub>z</sub>', 'Velocity components', 'Velocity along X, Y, Z in km/s.'],
  ['RA', 'Right Ascension', 'Sky "longitude", measured eastward along the celestial equator, in hours (0–24 h).'],
  ['Dec', 'Declination', 'Sky "latitude", degrees north (+) or south (−) of the celestial equator.'],
  ['GMST', 'Greenwich Mean Sidereal Time', 'Earth\'s rotation angle relative to the stars. Used to spin the 3D Earth.'],
  ['ε', 'Obliquity of the ecliptic', 'Tilt of Earth\'s axis: 23.4392911°.'],
  ['DEMO', 'Demo data', 'Synthetic objects used when NASA/JPL cannot be reached. Not real.'],
  ['Approximate', 'Fallback trajectory', 'Path computed from orbital elements because Horizons vectors were unavailable.'],
];

const ELEMENTS = [
  ['e', 'Eccentricity', '—', 'Shape of the orbit: 0 = circle, 0–1 = ellipse, ≥ 1 = open (hyperbola).'],
  ['a', 'Semi-major axis', 'au', 'Half the longest diameter of the orbit; sets the orbital period.'],
  ['q', 'Perihelion distance', 'au', 'Closest distance to the Sun: q = a(1 − e).'],
  ['Q (ad)', 'Aphelion distance', 'au', 'Farthest distance from the Sun: Q = a(1 + e).'],
  ['i', 'Inclination', 'deg', 'Tilt of the orbit relative to the ecliptic.'],
  ['Ω (om)', 'Longitude of ascending node', 'deg', 'Where the orbit crosses the ecliptic going north.'],
  ['ω (w)', 'Argument of perihelion', 'deg', 'Angle from the ascending node to perihelion.'],
  ['M (ma)', 'Mean anomaly', 'deg', 'Where the object is along its orbit at the epoch, as a uniformly increasing angle.'],
  ['t<sub>p</sub> (tp)', 'Time of perihelion passage', 'JD TDB', 'When the object is closest to the Sun.'],
  ['n', 'Mean motion', 'deg/day', 'Average angular speed: n = 360° / P.'],
  ['P (per)', 'Orbital period', 'days', 'Time for one orbit. P = 2π √(a³ / GM<sub>☉</sub>).'],
  ['epoch', 'Osculating epoch', 'JD TDB', 'The date the elements are valid for.'],
  ['U', 'Uncertainty (condition) code', '0–9', 'Orbit quality: 0 = very well known, 9 = very uncertain.'],
  ['MOID', 'Earth MOID', 'au', 'See abbreviations.'],
];

const PHYS = [
  ['diameter', 'Diameter', 'km', 'Measured size (radar, infrared, occultation).'],
  ['extent', 'Extent', 'km', 'Three axis lengths a × b × c. Used to stretch the 3D model.'],
  ['albedo', 'Geometric albedo', '—', 'Reflectivity (see p).'],
  ['rot_per', 'Rotation period', 'h', 'How long one spin takes. Used to spin the 3D model.'],
  ['H', 'Absolute magnitude', 'mag', 'See abbreviations.'],
  ['G', 'Slope parameter', '—', 'How brightness changes with the Sun–object–observer angle.'],
  ['GM', 'Gravitational parameter', 'km³/s²', 'Mass × G.'],
  ['density', 'Bulk density', 'g/cm³', 'Mass ÷ volume.'],
  ['BV, UB', 'Colour indices', 'mag', 'Brightness differences between colour filters.'],
  ['spec_B, spec_T', 'Spectral type', '—', 'Bus/SMASS and Tholen classes, e.g. S (stony), C (carbon-rich), X.'],
];

const CLASSES = [
  ['APO', 'Apollo', 'Earth-crossing; a > 1.0 au, q < 1.017 au.'],
  ['ATE', 'Aten', 'Earth-crossing; a < 1.0 au, Q > 0.983 au.'],
  ['AMO', 'Amor', 'Approach Earth from outside: 1.017 < q < 1.3 au.'],
  ['IEO', 'Atira', 'Orbit entirely inside Earth\'s: Q < 0.983 au.'],
  ['MBA', 'Main-belt asteroid', 'Between Mars and Jupiter.'],
  ['JFc', 'Jupiter-family comet', 'Short-period comet, P < 20 years.'],
  ['HTC', 'Halley-type comet', 'Period 20–200 years.'],
];

const CONSTANTS = [
  ['1 au', `${num(AU_KM, 1)} km`, 'IAU 2012 definition'],
  ['1 LD', `${num(LD_KM)} km`, 'Mean Earth–Moon distance'],
  ['R<sub>⊕</sub>', `${num(EARTH_R, 1)} km`, 'Mean Earth radius (also 6,378.137 km equatorial, used by the Moon formula)'],
  ['R<sub>☾</sub>', `${num(MOON_R, 1)} km`, 'Mean Moon radius'],
  ['GM<sub>☉</sub>', `${GM_SUN.toExponential(11)} km³/s²`, 'Sun\'s gravitational parameter'],
  ['GM<sub>⊕</sub>', '398,600.4418 km³/s²', 'Earth\'s gravitational parameter'],
  ['ε', `${(OBLIQUITY / DEG).toFixed(7)}°`, 'Obliquity of the ecliptic at J2000'],
  ['J2000', 'JD 2451545.0', '2000-01-01 12:00 TT'],
  ['1 day', '86,400 s', ''],
];

const UNITS = [
  ['km', 'kilometre', 'Distances, positions, sizes.'],
  ['m', 'metre', 'Small sizes (1 km = 1,000 m).'],
  ['au', 'astronomical unit', '149,597,870.7 km.'],
  ['LD', 'lunar distance', '384,400 km.'],
  ['km/s', 'kilometre per second', 'Speeds. 1 km/s = 3,600 km/h.'],
  ['s, min, h, d', 'second, minute, hour, day', 'Time spans. 1 d = 86,400 s.'],
  ['°, ′, ″', 'degree, arcminute, arcsecond', '1° = 60′ = 3,600″.'],
  ['h m s (RA)', 'hours, minutes, seconds of RA', '24 h = 360°, so 1 h = 15°.'],
  ['mag', 'magnitude', 'Logarithmic brightness; 5 mag = 100× brightness.'],
  ['km³/s²', 'gravitational parameter', 'G × mass.'],
];

// ------------------------------------------------------------------ formulas
function formulas() {
  return [
    `<section id="u-time"><h2>Time</h2>`,
    card('Julian Date from a calendar date',
      fx(`JD = ${fr('t<sub>Unix</sub> (ms)', '86 400 000')} + 2 440 587.5`) +
      '<p>The app turns every time into a Julian Date (days since 4713 BC), so time differences are plain subtraction.</p>',
      'every date, timeline, countdown', 'JPL gives JD in TDB; the ~69 s TDB−UTC offset is ignored.'),
    card('Countdown to closest approach',
      fx('Δt = JD<sub>CA</sub> − JD<sub>now</sub>  (days)') + fx('days → d, h, m, s  :  Δt × 86 400 s'),
      'the big countdown, HUD "Closest approach in …"'),
    `</section>`,

    `<section id="u-dist"><h2>Distance &amp; speed conversions</h2>`,
    card('Astronomical units → kilometres → lunar distances',
      fx(`d<sub>km</sub> = d<sub>au</sub> × 149 597 870.7`) + fx(`d<sub>LD</sub> = ${fr('d<sub>km</sub>', '384 400')}`),
      'list, details, CSV export (CAD gives distances in au)'),
    card('Distance from a position vector',
      fx('r = |<b>r</b>| = √(x² + y² + z²)'),
      'HUD distance, closest-approach search, path colours'),
    card('Height above Earth\'s surface',
      fx('h = r − R<sub>⊕</sub> = r − 6 371 km'),
      '"Height above surface", HUD altitude'),
    card('Distance to the Moon',
      fx('d<sub>☾</sub> = |<b>r</b><sub>object</sub> − <b>r</b><sub>Moon</sub>|'),
      'HUD "Distance to Moon"'),
    card('Speed',
      fx('v = √(v<sub>x</sub>² + v<sub>y</sub>² + v<sub>z</sub>²)  (km/s)') + fx('v<sub>km/h</sub> = v<sub>km/s</sub> × 3 600'),
      'speed card, HUD'),
    card('Earth MOID in km',
      fx('MOID<sub>km</sub> = MOID<sub>au</sub> × 149 597 870.7'),
      'Orbit card'),
    `</section>`,

    `<section id="u-size"><h2>Size</h2>`,
    card('Diameter estimated from brightness (H)',
      fx(`D (km) = ${fr('1329', '√p')} × 10<sup>−H / 5</sup>`) +
      '<p>Used only when JPL has no measured diameter. The albedo p is unknown, so the app uses <b>p = 0.14</b> (typical near-Earth asteroid) for the main value and shows a range:</p>' +
      fx('D<sub>min</sub> = D(p = 0.25)  (bright surface)') + fx('D<sub>max</sub> = D(p = 0.05)  (dark surface)') +
      '<p>1329 km is the diameter of a body with p = 1 and H = 0. Values marked "~" are estimates.</p>',
      'Size card, list sizes, 3D model scale'),
    card('Which size the 3D model uses',
      fx('D = SBDB diameter  →  else CAD diameter  →  else D(H, p = 0.14)') +
      fx('radius = D / 2'),
      '3D object scale'),
    `</section>`,

    `<section id="u-coords"><h2>Coordinates &amp; sky position</h2>`,
    card('Ecliptic → equatorial coordinates',
      fx('x<sub>eq</sub> = x') + fx('y<sub>eq</sub> = y cos ε − z sin ε') + fx('z<sub>eq</sub> = y sin ε + z cos ε') +
      '<p>Rotates around the X axis by the axial tilt ε = 23.4392911°.</p>',
      'RA / Dec'),
    card('Right Ascension and Declination',
      fx('RA = atan2(y<sub>eq</sub>, x<sub>eq</sub>)   (0…360°, ÷ 15 → hours)') +
      fx('Dec = atan2(z<sub>eq</sub>, √(x<sub>eq</sub>² + y<sub>eq</sub>²))'),
      '"Sky position (RA / Dec)" at closest approach (geocentric)'),
    `</section>`,

    `<section id="u-traj"><h2>Trajectory</h2>`,
    card('1 · Horizons vectors (main source)',
      '<p>For the selected object the app downloads position <b>r</b> and velocity <b>v</b> from JPL Horizons:</p>' +
      fx('window = JD<sub>CA</sub> ± 3 days,  step = 20 min  →  433 samples') +
      fx('frame: centre = Earth (500@399), plane = ecliptic, axes = ICRF/J2000, units km & km/s') +
      '<p>JPL computes these with a full numerical model (Sun, planets, Moon, relativity). The app does not change them.</p>',
      '3D path, HUD, path map, position card'),
    card('2 · Cubic Hermite interpolation between samples',
      '<p>For a time t between samples A (t<sub>A</sub>) and B (t<sub>B</sub>), with h = t<sub>B</sub> − t<sub>A</sub> (seconds) and s = (t − t<sub>A</sub>) / h:</p>' +
      fx('<b>r</b>(t) = h<sub>00</sub><b>r</b><sub>A</sub> + h<sub>10</sub> h <b>v</b><sub>A</sub> + h<sub>01</sub><b>r</b><sub>B</sub> + h<sub>11</sub> h <b>v</b><sub>B</sub>') +
      fx('h<sub>00</sub> = 2s³ − 3s² + 1,  h<sub>10</sub> = s³ − 2s² + s,  h<sub>01</sub> = −2s³ + 3s²,  h<sub>11</sub> = s³ − s²') +
      '<p>The velocity is the time-derivative of the same polynomial. Using both position and velocity keeps the curve smooth and accurate to well below the scale you can see.</p>',
      'smooth motion every frame, timeline scrubbing'),
    card('3 · Finding the exact closest approach',
      '<p>Take the sample with the smallest r, then narrow down between its neighbours with a golden-section search (80 steps):</p>' +
      fx(`φ = ${fr('√5 − 1', '2')} ≈ 0.618,   c = b − φ(b − a),   d = a + φ(b − a)`) +
      fx('if r(c) &lt; r(d): b ← d   else: a ← c') +
      fx('t<sub>CA</sub> = (a + b) / 2,   d<sub>CA</sub> = r(t<sub>CA</sub>)'),
      '"Position at closest approach", CA marker, path labels'),
    card('4 · Fallback: two-body orbit from SBDB elements (marked "Approximate")',
      '<p>Used only if Horizons fails. Elliptical orbit (e &lt; 1):</p>' +
      fx(`n = √${fr('GM<sub>☉</sub>', 'a³')},   M = M<sub>0</sub> + n (t − t<sub>epoch</sub>)`) +
      fx('Kepler\'s equation:  E − e sin E = M   (solved by Newton\'s method)') +
      fx('x′ = a (cos E − e),   y′ = b sin E,   b = a √(1 − e²)') +
      fx(`ẋ′ = −a sin E · Ė,   ẏ′ = b cos E · Ė,   Ė = ${fr('n', '1 − e cos E')}`) +
      '<p>Open orbit (e ≥ 1, comets):</p>' +
      fx(`a = ${fr('q', 'e − 1')},   M = n (t − t<sub>p</sub>),   e sinh H − H = M`) +
      fx('x′ = a (e − cosh H),   y′ = b sinh H,   b = a √(e² − 1)') +
      '<p>Then rotate from the orbit plane (x′, y′) into ecliptic coordinates with Ω, i, ω:</p>' +
      fx('x = (cosΩ cosω − sinΩ sinω cos i) x′ + (−cosΩ sinω − sinΩ cosω cos i) y′') +
      fx('y = (sinΩ cosω + cosΩ sinω cos i) x′ + (−sinΩ sinω + cosΩ cosω cos i) y′') +
      fx('z = (sinω sin i) x′ + (cosω sin i) y′') +
      '<p>Subtract Earth\'s position, then anchor the path to JPL\'s official numbers:</p>' +
      fx('<b>r</b><sub>geo</sub> = <b>r</b><sub>object</sub> − <b>r</b><sub>Earth</sub>,   <b>v</b><sub>geo</sub> = <b>v</b><sub>object</sub> − <b>v</b><sub>Earth</sub>') +
      fx('<b>c</b> = d<sub>CAD</sub> · r̂<sub>CA</sub> − <b>r</b><sub>CA</sub>   (shift so the miss distance equals CAD\'s)') +
      fx('t′ = t + (t<sub>CAD</sub> − t<sub>CA</sub>)   (shift so the time equals CAD\'s)'),
      'trajectory when Horizons is unavailable', 'Ignores planetary pulls, so the direction of approach can be off; distance and time are forced to match JPL.'),
    card('5 · Last resort / demo: hyperbolic flyby of Earth (marked "Rough estimate" or "Demo")',
      fx(`a = ${fr('GM<sub>⊕</sub>', 'v<sub>∞</sub>²')},   e = 1 + ${fr('r<sub>p</sub>', 'a')},   n = √${fr('GM<sub>⊕</sub>', 'a³')}`) +
      fx('M = n (t − t<sub>CA</sub>),   e sinh H − H = M,   x′ = a (e − cosh H),  y′ = a√(e² − 1) sinh H') +
      '<p>r<sub>p</sub> = CAD distance, v<sub>∞</sub> = CAD v<sub>∞</sub>. The direction in space is unknown here, so it is chosen pseudo-randomly from the designation.</p>',
      'demo data, or when neither Horizons nor SBDB answer'),
    `</section>`,

    `<section id="u-bodies"><h2>Earth, Sun &amp; Moon</h2>`,
    card('Earth\'s orbit around the Sun (JPL/Standish approximate elements)',
      fx(`T = ${fr('JD − 2 451 545.0', '36 525')}   (centuries since J2000)`) +
      fx('a = 1.00000261 + 0.00000562 T  au') +
      fx('e = 0.01671123 − 0.00004392 T') +
      fx('i = −0.00001531 − 0.01294668 T  °') +
      fx('L = 100.46457166 + 35 999.37244981 T  °') +
      fx('ϖ = 102.93768193 + 0.32327364 T  °,   Ω = 0') +
      fx('ω = ϖ − Ω,   M = L − ϖ') +
      '<p>These go into the same Kepler routine as above.</p>',
      'Sun direction, Kepler fallback'),
    card('Direction of the Sun from Earth',
      fx(`ŝ = −${fr('<b>r</b><sub>Earth</sub>', '|<b>r</b><sub>Earth</sub>|')}`),
      'lighting of Earth, Moon and the object; comet tail direction'),
    card('Earth\'s rotation (GMST)',
      fx('θ = 280.46061837° + 360.98564736629° × (JD − 2 451 545.0)   (mod 360°)'),
      'spinning the 3D Earth so day/night and continents are in the right place'),
    card('3D Earth orientation',
      fx('Earth = R<sub>x</sub>(−ε) · R<sub>z</sub>(θ) · globe') +
      '<p>The globe is tilted by ε about X (equatorial → ecliptic), then spun by GMST about its pole. Texture longitude 0° faces +X when θ = 0.</p>',
      '3D view'),
    card('Moon position (low precision, after P. Schlyter)',
      fx('d = JD − 2 451 543.5') +
      fx('N = 125.1228° − 0.0529538083 d,   i = 5.1454°,   ω = 318.0634° + 0.1643573223 d') +
      fx('a = 60.2666 R<sub>⊕</sub>,   e = 0.0549,   M = 115.3654° + 13.0649929509 d') +
      '<p>Solve Kepler\'s equation, convert to ecliptic longitude λ and latitude β, then add the largest perturbations (with D = Moon − Sun mean longitude, F = Moon argument of latitude, M<sub>☉</sub> = Sun mean anomaly):</p>' +
      fx('Δλ = −1.274 sin(M − 2D) + 0.658 sin 2D − 0.186 sin M<sub>☉</sub> − 0.059 sin(2M − 2D) − 0.057 sin(M − 2D + M<sub>☉</sub>) + …') +
      fx('Δβ = −0.173 sin(F − 2D) − 0.055 sin(M − F − 2D) − 0.046 sin(M + F − 2D) + 0.033 sin(F + 2D) + 0.017 sin(2M + F)') +
      fx('Δr = −0.58 cos(M − 2D) − 0.46 cos 2D   (R<sub>⊕</sub>)') +
      fx('λ<sub>J2000</sub> = λ − 3.82394×10<sup>−5</sup>° × d   (precession)') +
      fx('<b>r</b><sub>☾</sub> = r · 6 378.137 · (cosβ cosλ, cosβ sinλ, sinβ)  km') +
      '<p>Accuracy ≈ 0.3° (a few thousand km) — fine for context; the Moon is not part of JPL\'s miss distance.</p>',
      'Moon in 3D, Moon orbit ring, path map, HUD Moon distance'),
    `</section>`,

    `<section id="u-visual"><h2>Visual encodings</h2>`,
    card('List "closeness" bar (orange → yellow)',
      fx('w = max(0.04, 1 − log<sub>10</sub>(1 + 9 · d<sub>LD</sub> / d<sub>max</sub>))') +
      '<p>d<sub>max</sub> = the "Max distance" filter. Full bar = passes almost at Earth; nearly empty = near the filter limit. The colour is the same for all; only the length matters.</p>',
      'list items'),
    card('3D path colour (orange-red → blue)',
      fx(`t = clamp(${fr('ln(r / d<sub>CA</sub>)', 'ln 25')}, 0, 1),   colour = mix(#ff5a36, #39c6ff, t)`) +
      '<p>Orange-red at the closest point, fading to blue where it is 25× farther away. The bright part of the line is the path already travelled.</p>',
      '3D trajectory line'),
    card('Object spin',
      fx(`angle = 2π · ${fr('24 · JD', 'P<sub>rot</sub> (h)')}   about a fixed tilted axis`) +
      '<p>P<sub>rot</sub> from SBDB "rot_per"; if missing, a pseudo-random 3–12 h derived from the designation.</p>',
      '3D model rotation'),
    card('Procedural shape',
      fx('r(<b>u</b>) = 1 + Σ<sub>k=0..3</sub> A·0.42<sup>k</sup> · noise(f·2<sup>k</sup> <b>u</b>) − craters') +
      fx(`axes = (a, b, c) / ∛(a·b·c)   (from SBDB "extent" if listed, else random)`) +
      '<p><b>u</b> is a unit direction on the sphere; the seed is the designation, so each object always gets the same rock. Craters lower r inside a bowl (1 − x²) and raise a small rim. The result has mean radius 1 and is scaled to the real radius.</p>',
      '3D object model (unless a .obj shape is loaded)'),
    card('Comet tail',
      fx('tail direction = −ŝ   (always away from the Sun)'),
      'comet coma & tail option'),
    card('Path map projections',
      fx('Top: (x, y)    Side: (x, z)    Front: (y, z)') +
      fx('screen = centre + pan + scale × (horizontal, −vertical)'),
      'Path Map'),
    `</section>`,

    `<section id="u-data"><h2>Data handling</h2>`,
    card('Caching',
      fx('close-approach list: 3 h,   object data &amp; trajectories: 7 days') +
      '<p>After that the app fetches fresh data. If the network fails it uses the old copy and says "Cached"; with no copy at all it shows DEMO data.</p>',
      'all API calls'),
    `</section>`,
  ].join('');
}

// ------------------------------------------------------------------ worked example
function example(ap, det, traj, maxLD) {
  if (!ap) return '<div class="ex"><h3>Worked example</h3><p class="muted">Select an object in the list to see the formulas applied to its real numbers.</p></div>';
  const lines = [];
  lines.push(fx(`d<sub>km</sub> = ${ap.distAu.toFixed(8)} au × 149 597 870.7 = <b>${num(ap.distKm)} km</b>`));
  lines.push(fx(`d<sub>LD</sub> = ${num(ap.distKm)} / 384 400 = <b>${ap.distLD.toFixed(3)} LD</b>`));
  lines.push(fx(`h = ${num(ap.distKm)} − 6 371 = <b>${num(ap.distKm - EARTH_R)} km</b> above the surface`));
  lines.push(fx(`v = ${ap.vRel.toFixed(3)} km/s × 3 600 = <b>${num(ap.vRel * 3600)} km/h</b>`));
  if (ap.H != null) {
    const d = estimateDiameterKm(ap.H) * 1000, lo = estimateDiameterKm(ap.H, 0.25) * 1000, hi = estimateDiameterKm(ap.H, 0.05) * 1000;
    lines.push(fx(`D = 1329 / √0.14 × 10<sup>−${ap.H} / 5</sup> = <b>${num(d)} m</b>   (range ${num(lo)}–${num(hi)} m)${ap.diameterEstimated ? '' : '  — not used: JPL lists a measured diameter'}`));
  }
  const w = Math.max(0.04, 1 - Math.log10(1 + (ap.distLD * 9) / maxLD));
  lines.push(fx(`bar = max(0.04, 1 − log<sub>10</sub>(1 + 9 × ${ap.distLD.toFixed(3)} / ${maxLD})) = <b>${(w * 100).toFixed(0)} %</b>`));
  lines.push(fx(`Δt = ${ap.jd.toFixed(5)} − ${nowJd().toFixed(5)} = ${(ap.jd - nowJd()).toFixed(5)} d = <b>${fmtDuration(ap.jd - nowJd())}</b>`));
  if (traj) {
    const [x, y, z] = traj.ca.p;
    const rd = eclToRaDec(traj.ca.p);
    const sq = (v) => (v < 0 ? `(−${num(-v)})²` : `${num(v)}²`);
    lines.push(fx(`r<sub>CA</sub> = √(${sq(x)} + ${sq(y)} + ${sq(z)}) = <b>${num(traj.ca.dist)} km</b> at ${fmtUtc(traj.ca.jd, true)}`));
    lines.push(fx(`RA / Dec = <b>${fmtRa(rd.ra)} / ${fmtDec(rd.dec)}</b>`));
    const diff = traj.ca.dist - ap.distKm;
    lines.push(`<p class="muted">Trajectory source: ${esc(traj.note)}. Difference from CAD's nominal distance: ${num(diff)} km (${((diff / ap.distKm) * 100).toFixed(3)} %).</p>`);
  } else lines.push('<p class="muted">Trajectory still loading…</p>');
  return `<div class="ex"><h3>Worked example — ${esc(ap.name)}${ap.demo ? ' (DEMO data)' : ''}</h3>${lines.join('')}</div>`;
}

// ------------------------------------------------------------------ render
export function renderUnits(el, { ap, det, traj, maxLD }) {
  const scroll = el.scrollTop;
  el.innerHTML = `
    <h1>Units, abbreviations &amp; formulas</h1>
    <p class="lead">Everything the app shows, what each short form means, and exactly how each number is calculated. The constants and formulas below are the ones in the app's code.</p>
    <nav class="u-nav">
      <a href="#u-example">Worked example</a><a href="#u-abbr">Abbreviations</a><a href="#u-units">Units</a><a href="#u-const">Constants</a>
      <a href="#u-elements">Orbital elements</a><a href="#u-phys">Physical data</a><a href="#u-classes">Orbit classes</a>
      <a href="#u-time">Time</a><a href="#u-dist">Distance &amp; speed</a><a href="#u-size">Size</a><a href="#u-coords">Coordinates</a>
      <a href="#u-traj">Trajectory</a><a href="#u-bodies">Earth, Sun &amp; Moon</a><a href="#u-visual">Visuals</a><a href="#u-data">Data</a>
    </nav>
    <section id="u-example">${example(ap, det, traj, maxLD)}</section>
    <section id="u-abbr"><h2>Abbreviations</h2>${table(['Short', 'Full form', 'Meaning'], ABBR)}</section>
    <section id="u-units"><h2>Units</h2>${table(['Unit', 'Name', 'Notes'], UNITS)}</section>
    <section id="u-const"><h2>Constants used</h2>${table(['Symbol', 'Value', 'Notes'], CONSTANTS)}</section>
    <section id="u-elements"><h2>Orbital elements (Orbit card)</h2>${table(['Symbol', 'Name', 'Unit', 'Meaning'], ELEMENTS)}</section>
    <section id="u-phys"><h2>Physical parameters (Physical data card)</h2>${table(['Name', 'Full form', 'Unit', 'Meaning'], PHYS)}</section>
    <section id="u-classes"><h2>Orbit classes</h2>${table(['Code', 'Name', 'Definition'], CLASSES)}</section>
    ${formulas()}`;
  el.scrollTop = scroll;
  el.querySelectorAll('.u-nav a').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    const t = el.querySelector(a.getAttribute('href'));
    if (t) el.scrollTo({ top: t.offsetTop - 60, behavior: 'smooth' });
  }));
}
