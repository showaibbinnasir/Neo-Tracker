# NEO Close-Approach Tracker — Specification & Design

## 1. Goal
A Windows desktop application that lists asteroids and comets passing close to Earth,
using NASA/JPL's public APIs, and shows each pass as:

1. **Data mode**: a table of upcoming close approaches, plus full details for the selected object
   (approach time, distance with uncertainty, speed, geocentric position, RA/Dec, orbit, physical data).
2. **3D mode**: a real-scale 3D scene of the encounter. Earth (rotating, tilted, sunlit), the Moon and the object
   move along their real trajectories. A timeline controls the scene. The camera can follow
   the object (chase), ride on it (cockpit), or orbit Earth. Drag to look around.
3. **Path map mode**: 2D map of the paths of all loaded objects around Earth,
   viewed from top, side or front, with closest-approach markers, the Moon's orbit and distance rings.

## 2. Requirements

| ID | Requirement |
|----|-------------|
| R1 | Fetch upcoming Earth close approaches (configurable window and max distance), sorted by date or distance. |
| R2 | For a selected object, fetch orbit and physical parameters (diameter, extent, rotation, albedo). |
| R3 | For a selected object, fetch geocentric position/velocity vectors for ±N days around closest approach. |
| R4 | If vectors cannot be fetched, compute an approximate trajectory from orbital elements (Kepler) anchored to the official approach distance. |
| R5 | Cache all API responses on disk; work offline from cache; provide a clearly labelled DEMO dataset when there is no network. |
| R6 | 3D view at true scale with Earth, Moon, Sun lighting, trajectory line coloured by distance, closest-approach marker. |
| R7 | Camera modes: Earth orbit, object chase, object cockpit. Mouse drag to look around, wheel to zoom. |
| R8 | Object model: real shape if the user loads one (.obj, e.g. from DAMIT/PDS); otherwise a procedural rock that is unique per object, scaled to its diameter and to its axis ratios if JPL lists them, spinning at the listed rotation period. Optional comet coma and tail pointing away from the Sun. |
| R9 | Timeline: play/pause, speed presets, scrubber, jump to closest approach. Live HUD: time, countdown, distance (km, LD, above surface), speed. |
| R10 | Path map: all loaded trajectories, zoom/pan, three projections, labels. |
| R11 | Export list as CSV. |
| R12 | Package as a Windows app (portable zip and installer). |
| R13 | Pattern study: fetch every pass within a distance limit over a past window, the passers' orbits and NEO population counts; test Moon phase, month, distance (d² law), size, discovery lead time, orbit class and tilt; label each as physics, observation bias or chance. Bundled JPL snapshot when offline. |
| R14 | Alerts: background JPL check (1–24 h) in the main process; Windows notifications for new passes within a threshold, revisions (>15 % distance or >1 h time), and reminders 24 h and 1 h before; history and watch list in the UI. |
| R16 | Background sky from a real star catalogue (Hipparcos/XHIP to mag 8) in the ecliptic J2000 frame, with B–V colours, Milky Way, optional IAU constellation figures and bright-star names; magnitude limit per graphics preset. |
| R17 | Milky Way image from NASA SVS Deep Star Maps 2020 (Gaia DR2), catalogue stars removed, sized by graphics preset; Galactic centre camera button. |
| R18 | Top bar fits any window width: secondary actions in one Menu dropdown; tabs fold into a dropdown below 1020 px; window controls never hidden. |
| R19 | Accuracy tab: compare the app's Moon and Earth formulas, closest-approach search, two-body fallback and Monte Carlo against JPL Horizons/CAD; live or bundled JPL reference data. |
| R20 | Uncertainty: seeded Monte Carlo (2,000 clones) from SBDB covariance (full precision), mapped to the Modified Target Plane, compared with CAD 3σ; JPL Sentry impact risk. |
| R21 | Research export: results, methods, BibTeX, raw JPL responses with provenance (URL, fetch time, SHA-256) and a checksum manifest. |
| R22 | Data source switch: NASA/JPL or ESA NEOCC for every feature and for background alerts; ESA trajectories rebuilt from ESA directions plus ESA closest-approach distance and time (fitted hyperbola). |
| R23 | 3D panels collapsible (accordion) with remembered state; H toggles both. |
| R24 | Photo capture of the 3D View with app name, logo, object, source and the scene's UTC moment; saved through a Save dialog. |
| R25 | Top bar holds main pages, a Live/Cached/Demo source tile, alerts and Menu; data source, secondary pages and actions live in the Menu. |
| R26 | NASA vs ESA comparison: coverage, close approaches, orbits, physical data, risk lists and trajectories, with absolute, relative and combined-σ differences, overall summary and Markdown report. |
| R27 | Compare objects: any two objects by search or from the list; size to scale, orbits, close approaches 1900–2200, side-by-side figures with differences; source-aware. |
| R15 | Background running: tray icon and menu, close-to-tray, single instance, optional start with Windows (hidden, `--background`). |

## 3. Data sources (no API key needed)

| Purpose | Endpoint | Notes |
|---|---|---|
| Close-approach list | `https://ssd-api.jpl.nasa.gov/cad.api` | `date-min`, `date-max=+D`, `dist-max=xLD`, `diameter=true`, `fullname=true` |
| Object details | `https://ssd-api.jpl.nasa.gov/sbdb.api` | `sstr=<des>`, `phys-par=1` |
| Trajectory vectors | `https://ssd.jpl.nasa.gov/api/horizons.api` | `EPHEM_TYPE=VECTORS`, `CENTER='500@399'` (Earth centre), ecliptic J2000, km & km/s, CSV |

Units inside the app: **km, km/s, Julian Date (TDB)**. Frame: **geocentric ecliptic J2000** with +Z toward the ecliptic north pole.

## 4. Architecture

```
┌──────────────── Electron main process ────────────────┐
│ main.js        window, menu, IPC                      │
│ main/api.js    HTTP (Chromium net stack → OS proxies) │
│ main/alerts.js background checks, notifications, tray │
│ main/alerts-logic.js  pure alert rules (tested)       │
│                disk cache (userData/cache, TTL)       │
└───────────────▲──────────────────────────────────────-┘
                │ IPC (contextBridge: window.neoApi)
┌───────────────┴──────── Renderer (src/) ──────────────┐
│ app.js          state, list, details, tabs, timeline  │
│ data.js         parsing, trajectory build, fallback,  │
│                 demo data                             │
│ astro.js        time, Kepler, Earth/Moon/Sun, GMST,   │
│                 Hermite interpolation (pure, tested)  │
│ view3d.js       three.js scene, cameras, HUD          │
│ asteroidModel.js shape families, composition, boulders│
│ sky.js          real star catalogue, Milky Way, const.│
│ accuracy.js     checks vs JPL Horizons / CAD          │
│ uncertainty.js  Monte Carlo from covariance, MTP       │
│ research.js     research package (main/research.js)   │
│ pattern.js      pattern study statistics + charts     │
│ alerts.js       alert settings panel                  │
│ pathview.js     2D canvas path map                    │
└───────────────────────────────────────────────────────┘
```

### Precision strategy (3D)
Distances reach ~10⁷ km while objects can be tens of metres wide. The app uses two scenes:
- **World scene** (Earth, Moon, paths, markers) uses a logarithmic depth buffer.
- **Object scene** holds only the object at the origin. It is drawn after clearing depth, with a copy of the camera
  placed at `cameraPos − objectPos`. That difference is computed in double precision, so the small body never jitters.

### Trajectory model
- Horizons samples every 20 min over ±3 days. Positions between samples come from cubic Hermite interpolation
  (positions + velocities), which is far more accurate than the sampling itself needs.
- Fallback: two-body heliocentric propagation of the object (SBDB elements) and of Earth (Standish elements),
  subtracted. The result is shifted so the closest point matches CAD's nominal distance. It is marked **approximate** in the UI.

## 5. Known limits
- Real 3D shape models exist for only a few hundred asteroids and are not served by these APIs. That is why they are loaded as .obj files.
- CAD and Horizons times are TDB; the UI shows them as UTC. The ~69 s offset is ignored.
- The demo dataset is synthetic and is labelled as such everywhere it appears.

