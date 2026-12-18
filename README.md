# NEO Tracker

A Windows desktop app that shows asteroids and comets passing close to Earth. It uses NASA/JPL's free public APIs, and you don't need an API key.

- **Data**: lists upcoming close approaches. For the selected object it shows the approach time with uncertainty, distance (km / LD / au) with the 3σ range, and speed. It also shows its position at closest approach (geocentric X/Y/Z, velocity, RA/Dec), orbital elements and physical data.
- **3D View**: shows the encounter at true scale, with a photoreal Earth (city lights at night, ocean glint, drifting clouds, atmosphere glow), bloom and lens flare. Graphics quality is under 3D View ▸ Graphics (Auto/Low/Medium/High/Ultra). Earth rotates and is lit by the Sun, the Moon is in its real position, and the trajectory line is coloured by distance. A timeline lets you move through the pass.
  - **Earth** camera: orbit around Earth.
  - **Chase** camera: follows the object. Drag to look around it, scroll to zoom from its surface out to Earth.
  - **Cockpit** camera: sit on the object. Drag to look around, scroll to zoom the lens. "Look at Earth" locks the view back onto Earth.
  - Shape: chosen by physics from what JPL knows: rubble pile, spinning top, contact binary, monolith (fast spinners) or elongated, with boulders and self-shadowing. Colour follows the spectral type or albedo (C, S, X/M, E, V). It is scaled to the real diameter, uses JPL's axis ratios when they exist, and spins at the listed rotation period. Hover the Model row for the reason. If you have a real shape model (.obj, e.g. from [DAMIT](https://astro.troja.mff.cuni.cz/projects/damit/) or NASA PDS), you can load it instead. The comet coma and tail can be switched on for any object.
- **Path Map**: shows the paths of all loaded objects around Earth from the top, side or front. It includes distance rings, the Moon's orbit and closest-approach markers.
- **NASA or ESA data**: a top-bar dropdown switches every feature between NASA/JPL and ESA's NEO Coordination Centre (close approaches, orbits and covariance, physical data, risk list, encounter catalogue and ephemerides).
- **Photos**: save a captioned PNG of the 3D View (P), stamped with the moment shown in the pass.
- **Cinematic cockpit**: camera shake and motion blur when an object passes very close to Earth (cockpit view; can be switched off).
- **Compare**: any two asteroids or comets side by side, found by search or sent from the list with ⇄: sizes to scale, both orbits, every Earth close approach 1900–2200, and a table of physical, orbital and risk figures.
- **NASA vs ESA**: compares both agencies' close approaches, orbits, physical data, impact-risk lists and trajectories object by object, with absolute, relative and σ differences and an overall summary; saves as a Markdown report.
- **Accuracy**: checks every number the app computes (Moon and Earth formulas, closest-approach search, two-body fallback, Monte Carlo) against NASA/JPL, with measured errors.
- **Uncertainty & impact risk**: JPL Sentry status, and a seeded 2,000-orbit Monte Carlo from JPL's covariance on the Modified Target Plane, checked against JPL's own 3σ range.
- **Research export**: one folder with results, auto-written methods, BibTeX, and every JPL response used, with URLs, fetch times and SHA-256 checksums.
- **Pattern Study**: tests a year (or 6 months / 2 years) of close passes against chance: Moon phase, month, distance, size, warning time, orbit type and tilt, and speed. Each result is labelled Real physics, How we look (telescope bias) or No pattern. Works offline from a built-in JPL snapshot.
- **Alerts and background running**: the bell button sets up Windows notifications for new passes within your distance, JPL revisions, and reminders 24 h and 1 h before. Closing the window keeps the app in the system tray, still checking JPL; it can also start with Windows.
- **Units**: every abbreviation and unit, the constants used, and every formula the app calculates with. It ends with a worked example that uses the selected object's real numbers.
- When you switch objects in 3D, a rotating-Moon loader shows each step: fetching the orbit, fetching the trajectory, then building the model.

- **Sci-fi HUD interface**: tactical-display styling throughout, with a live status bar along the bottom.
- **Real night sky**: 41,411 Hipparcos stars at their true positions, brightness and colours, NASA's Gaia-based Milky Way with the galactic core and dust lanes, a Galactic centre button, and optional constellation figures and star names (3D View options).
- **Launch screen**: the real sky around Orion, turning slowly, with shooting stars. The arrow (or Enter) opens the app.
- **Hover to learn**: point at any dotted unit or short form to see its full form and meaning.
- **About tab**: app overview, credits for all data, algorithms and libraries, and the developer profile. Press **?** for keyboard shortcuts.
- **Title bar**: custom space-themed window controls. Click the logo for the menu. **About** shows app credits and the developer profile.

Keyboard in 3D: `Space` play/pause · `1/2/3` camera mode · `C` jump to closest approach.

## Install
Download **NEO-Tracker-Setup-x.y.z.exe** from [Releases](https://github.com/showaibbinnasir/Neo-Tracker/releases/latest) and run it. The installer is unsigned, so Windows SmartScreen may ask you to confirm with "More info → Run anyway".

**Updates:** the installed app checks GitHub for a new version a few seconds after it starts. You can also click the version button (top right) or use **Help ▸ Check for updates**. If there is a new version, download it with one click, then choose **Restart & install** (or it installs when you close the app).

A portable zip is in each release too. It cannot update itself: the app tells you about a new version and opens the download page.

## Develop
```bash
npm install          # also copies three.js into src/vendor
npm start            # run the app
npm test             # orbital-math unit tests
npm run dist         # local Windows build into dist/ (no publishing)
npm run release:patch  # bump version, tag, push -> GitHub Actions builds & publishes the release
```

## Data sources
| What | API |
|---|---|
| Close-approach list | `ssd-api.jpl.nasa.gov/cad.api` |
| Orbit & physical data | `ssd-api.jpl.nasa.gov/sbdb.api` |
| Position/velocity vectors (±3 days, 20 min steps) | `ssd.jpl.nasa.gov/api/horizons.api` |

All responses are saved on disk (`%APPDATA%/NEO Tracker/cache`). The list is reused for 3 h; object data and paths are kept for 7 days. If the network fails, the app uses the cache. With no cache and no network, it shows a clearly labelled DEMO dataset.

If Horizons can't return vectors for an object, the app falls back to a two-body orbit built from the SBDB elements. That orbit is anchored to JPL's official approach distance and marked **Approximate** in the UI.

Release process: `docs/RELEASING.md`. Changes: `CHANGELOG.md`.

See `docs/SPEC.md` for requirements, architecture and accuracy notes.

## Licence
Copyright © 2026 Showaib bin Nasir. All rights reserved. The source is public so it can be viewed; it may not be copied, modified or redistributed without written permission. Official releases may be downloaded and used for personal, non-commercial purposes. Third-party components keep their own licences (see the About tab). See `LICENSE`.

NEO Tracker is not affiliated with or endorsed by NASA, JPL or ESA.
