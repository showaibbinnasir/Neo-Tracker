# Changelog

Each release's notes are taken from its section below, shown on the GitHub Release page and inside the app's update panel.

## v2.4.0: cinematic cockpit, steady path line
- **Cinematic cockpit view.** When an object passes very close to Earth (inside about 0.4 lunar distances), the cockpit camera now rumbles, harder the closer it gets, and Earth smears with motion blur as it rushes past. Both fade in and out smoothly, play only while the pass is moving, and apply to the cockpit view only. Switch them off under View controls › Camera › Cinematic shake & blur; they start off if Windows asks apps to reduce motion. Motion blur needs Medium graphics or higher.
- **Path line no longer jitters.** The path was stored as raw kilometres in 32-bit floats, which wobbled by tens of metres, the size of the object itself when the camera is beside it. It is now computed relative to the camera every frame in double precision. The line also passes exactly through the object, and the travelled part ends on it instead of at the last sample point.

## v2.3.0: compare any two objects
- **New Compare tab.** Pick any two asteroids or comets and see them side by side, from the data source chosen in the Menu:
  - **Search** by name, number or designation (Apophis, 99942, 2024 MK). Matches come from the loaded list at once and from JPL's small-body database as you type.
  - **From the list:** the ⇄ button on every object in the left-hand list sends it straight to Compare, filling A first, then B.
  - **Size to scale**, with a familiar object of similar size for reference; sizes estimated from brightness show their likely range.
  - **Both orbits from above**, with the inner planets' orbits and where each object and Earth are today.
  - **Every Earth close approach from 1900 to 2200** on one chart, with today and the Moon's distance marked.
  - **Side-by-side table:** size, brightness, albedo, rotation and type; orbit class, a, e, i, perihelion, aphelion, period and MOID; next and closest approach with speed; impact-monitoring status; observations and orbit quality; and a clearly labelled "energy if it hit" illustration. A difference column says how A and B compare.
  - Swap A and B, clear either, and the choice is remembered. Switching between NASA and ESA reloads both.
- Ctrl+5 opens Compare; Ctrl+6…9 open NASA vs ESA, Accuracy, Units and About.
- 63 automated tests.

## v2.2.1: comparison fixes
- **Orbits are now compared at the same moment.** NASA and ESA often publish orbits for different dates, and an Earth flyby changes an orbit a lot, so comparing them as published made the agencies look far apart. JPL's orbit is now integrated to ESA's date by JPL Horizons before comparing; objects that can't be brought to a common date are left out, and when the flyby lies between the two dates the σ test is skipped. Mean anomaly is compared too. For 2024 MK, JPL's orbit at ESA's pre-flyby date matches ESA's to the digits checked, while the flyby itself changed its semi-major axis by 1.2%.
- **ESA paths for very close passes fixed.** An object passing within a few Earth radii can sweep more than 180° of sky in a day, which the path rebuild folded back, putting the path hundreds of thousands of km off (seen for 2026 WG2). The angle is now summed step by step; tests on simulated passes at 11,740 km now match to under 1 km. This also fixes the 3D View and Path Map in ESA mode for such passes.
- **New "Disagreements beyond 3σ" section** lists passes where the agencies differ more than their uncertainties allow, with NASA's observation count and arc.
- Report tidied: no "+" on absolute values, times shown in UTC, the risk table shows the top 25 (the full list stays in the research package) with summary figures (ratio within a factor 2 and 10, Palermo difference, Torino agreement).

## v2.2.0: clean top bar, NASA vs ESA comparison
- **Cleaner top bar.** It now holds only the main pages (Data, 3D View, Path Map, Pattern Study), a **Live / Cached / Demo** tile naming the data source, alerts and Menu. Click the tile to change the source.
- **Menu** is grouped into Data source (NASA / JPL or ESA NEOCC), Pages (NASA vs ESA, Accuracy, Units & formulas, About) and Actions (Refresh, Export research package, Updates, Help). Ctrl+5…8 open the Menu pages.
- **New NASA vs ESA comparison page** (Menu › Pages). It fetches both agencies' data for the same window and matches every close approach object by object:
  - **Coverage:** passes in both lists, only in NASA's and only in ESA's (both limited to ESA's 0.05 au), with the reasons.
  - **Close approaches:** differences in miss distance (km and relative to NASA's value), closest-approach time (after converting ESA's UTC to TDB), speed and brightness (H, with the size ratio it implies). Each is tested against the two agencies' combined uncertainty, with a histogram of the differences in σ.
  - **Orbits** for the 10–50 closest passes: a, e, q, i, Ω and ω differences, absolute, relative and in σ, with the ratio of ESA's to NASA's uncertainty, plus MOID, orbit class and PHA agreement.
  - **Physical data:** diameter, albedo, rotation period and taxonomy where both agencies list them.
  - **Impact risk:** JPL Sentry against ESA's risk list: overlap, objects on one list only, impact probability ratio, Palermo difference and Torino agreement.
  - **Trajectories:** JPL Horizons against ESA-based paths for the closest passes.
  - **Summary:** median and 90th-percentile changes for every quantity, ESA ÷ NASA uncertainty ratios and the share of all values agreeing within 3σ.
  - **Save report** writes it all as a Markdown file; the research package now includes it (Markdown and JSON). Offline, the page uses the built-in NASA and ESA records of 2024 MK, clearly labelled: they agree to 941 m (3.2 ppm) in distance, 0.48 s in time and 0.03 ppm in semi-major axis, within 3σ.
- 57 automated tests.

## v2.1.0: ESA data, collapsible 3D panels, photos
- **Choose NASA or ESA data.** A new **Data** dropdown in the top bar switches the whole app between NASA/JPL and the **ESA NEO Coordination Centre**. The choice applies to every feature and is remembered, and background alerts follow it.
  - **List and details:** ESA's close-approach lists (within 0.05 au: next year and past 30 days), each pass refined with ESA's exact time, minimum possible distance and uncertainty.
  - **Orbit and physical data:** ESA's orbits with covariance and its physical properties.
  - **Risk:** ESA's risk list in place of JPL Sentry.
  - **Pattern Study:** ESA's catalogue of computed Earth encounters, with orbits and sizes from ESA's catalogue of all near-Earth asteroids. ESA publishes no discovery dates, so the warning-time test is left out.
  - **Monte Carlo:** runs on ESA's covariance and is checked against ESA's own 3σ range.
  - **Research export:** includes the ESA data, methods and references.
  - **3D View and Path Map:** ESA's ephemeris service gives distances to only 0.001 au, so the app rebuilds each path from ESA's precise sky positions and ESA's exact closest-approach distance and time. For 2024 MK this matches ESA's directions to 0.97″ and lies 29–39 km from JPL's path.
  - **Accuracy:** in ESA mode the tab checks the rebuilt paths, ESA's two-body fallback and the Monte Carlo against ESA. The Moon and Earth checks still use JPL, because ESA publishes no planet positions.
- **Collapsible 3D panels.** The readout panel and View controls each open and close from their headers. View controls is split into Camera, Sky & labels, Object model and Graphics sections. Press **H** to hide or show both panels.
- **Take photo** (Camera section, or **P**): saves a PNG of the view with the NEO Tracker name and logo, the object, the data source, its distance and speed, and the date and time of the moment shown in the pass (the scene's own clock, not the computer's). Photos go to Pictures › NEO Tracker by default.
- The top bar fits the new dropdown at every window size; the tabs fold into a dropdown below 1,340 px.
- 51 automated tests, including ESA parsers and checks on real ESA data for 2024 MK.

## v2.0.0: research tools
- **New Accuracy tab.** Checks every number the app calculates itself against NASA/JPL, live or from built-in JPL reference data:
  - Moon formula vs JPL Horizons: typically about 270 km off, at most about 550 km (3 arcminutes).
  - Earth orbit formula vs Horizons: up to about 15,500 km (21″ in the Sun's direction).
  - Closest-approach search vs JPL's close-approach database: within 0.02 s and 2 m for 2024 MK.
  - Two-body fallback: shows why it is pinned to JPL's distance and time.
  - Monte Carlo spread vs JPL's own 3σ range.
- **Uncertainty & impact risk** card for every real object in the Data tab:
  - JPL Sentry status (impact probability, Palermo and Torino scales, or "not on the risk list").
  - A seeded 2,000-orbit **Monte Carlo** from JPL's orbit covariance, drawn on the **Modified Target Plane**. It reports the miss-distance range, timing spread, clones hitting Earth and Earth's capture radius, and checks itself against JPL's 3σ range. For 2024 MK it gives −874 m to +933 m against JPL's ±927 m.
- **Export research package** (Menu, or the Accuracy tab) writes one folder with:
  - the close-approach list, Pattern Study, Accuracy and Monte Carlo results;
  - an auto-written methods section with this session's numbers, and a BibTeX file of sources;
  - every JPL response used, with its URL, fetch time and SHA-256, plus a checksum manifest.
- **More accurate maths:**
  - Orbit elements are now requested at full precision. JPL rounds them to about 3 significant digits by default.
  - The two-body fallback now starts from the JPL element set dated nearest the pass, which is about 26 times closer for 2024 MK (122,671 km against 3.2 million km).
  - Earth's centre now accounts for the Moon's pull on Earth, instead of using the Earth–Moon barycentre.
- Ctrl+1…7 covers the new tab. 40 automated tests, including checks against real JPL data.

## v1.9.0
- **The real Milky Way, including the galactic core.** The sky now uses NASA's Deep Star Maps 2020, plotted from 1.7 billion stars measured by ESA's Gaia mission. You can see the bright bulge around the centre of our galaxy in Sagittarius, the dark dust lanes, the star clouds, and the Large and Small Magellanic Clouds.
  - The 41,411 catalogue stars the app draws itself were removed from the image, so no star appears twice, and the image lines up with them exactly.
  - Brightness is set to what a dark-adapted eye sees, not a long-exposure photo.
  - Image size follows the Graphics setting: 2K on Low, 4K on Medium, 8K on High and Ultra.
- **Galactic centre button** in the 3D View turns the camera to the core (behind Earth or the asteroid). With Star names or Constellations on, it is labelled "Galactic centre · Sgr A*". In December it sits beside the Sun; passes in June and July show it best.
- **Top bar fits small windows.** Data source, Refresh, Updates and Help are now in one **Menu** dropdown, so the minimise, maximise and close buttons always show. In narrow windows the tabs fold into a single dropdown that shows the current tab.
- Ctrl+1…6 now includes the Pattern Study tab.

## v1.8.0
- **The real night sky.** The random star field is replaced by a real star catalogue: 41,411 stars from ESA's Hipparcos mission (XHIP compilation) down to magnitude 8, each at its true position with its true brightness and colour (blue-white hot stars, orange cool ones).
  - The **Milky Way** is drawn from a real outline catalogue, brightest toward Sagittarius, where the centre of our galaxy lies.
  - Everything is set in the same frame as Earth, the Moon and the asteroids, so the stars behind an asteroid in Chase or Cockpit view are the stars it would really pass in front of.
  - New 3D View options: **Constellations** (the 88 IAU constellation figures and names) and **Star names** (the brightest named stars, such as Sirius, Betelgeuse and Vega). Both are remembered.
  - Graphics presets set how faint the stars go: Low to magnitude 6 (about what the eye sees from a dark site), Ultra to magnitude 8.
- **Launch screen** shows the real winter sky around Orion, Taurus and Gemini, with the Milky Way, turning slowly about the celestial pole.

## v1.7.0
- **Ask & Show assistant removed.** It needed a paid Anthropic API key, which most people won't set up. Everything else works without any key.
- **New Pattern Study tab**: are close passes patterned, or coincidence? It pulls every pass within 0.5, 1 or 2 LD over the last 6 months, 1 year or 2 years from JPL, plus the orbits of those objects and counts for all near-Earth asteroids, then tests:
  - Moon phase at each pass, month of the year, how close they come, size, warning time, orbit type, orbit tilt and speed.
  - Each chart compares what was seen with what chance predicts, gives the test result (χ², KS or z-test) and a plain-English verdict: **Real physics**, **How we look** (telescope bias) or **No pattern**.
  - Works offline from a built-in JPL snapshot (Dec 2025 – Dec 2026).
- **Close-approach alerts** (bell button in the toolbar): a Windows notification when JPL lists a new pass within your distance (0.25–10 LD). It also tells you when JPL revises a pass and reminds you 24 hours and 1 hour before. Clicking a notification opens that object. Recent alerts and the passes being watched are in the bell panel.
- **Runs in the background**: closing the window keeps NEO Tracker in the system tray, still checking JPL (every 1–24 h, your choice). The tray menu shows the next pass and can check now, pause alerts or quit. Optional **Start with Windows** starts it quietly in the tray.
- **Better asteroids**: shapes now follow physics, using what JPL knows about each object.
  - Rubble piles, spinning tops with an equatorial ridge (fast-spinning large bodies, like Bennu and Ryugu), contact binaries (two lobes), solid monoliths (spin faster than 2.2 h, too fast for loose rubble) and elongated bodies.
  - Surface colour comes from the spectral type or albedo (dark carbon-rich C, stony S, metal-rich X/M, bright E, basaltic V). When JPL has neither, the app picks one from typical near-Earth asteroid proportions and labels it "assumed".
  - Hundreds of boulders, crater rims, darker hollows, and self-shadowing on Medium graphics and above. The spin axis now matches the body's shape.
  - The 3D panel's **Model** row says which shape and surface were chosen; hover it for the reason.

## v1.6.0
- **Ask & Show assistant** (Ask button, or Ctrl+K): ask in plain English, e.g. "What's the closest asteroid this month?" or "Show me the next pass from the asteroid in cockpit view".
  - It answers with live NASA/JPL figures, fetched through the app's own data tools, and never from memory.
  - It can operate the app for you: select objects, switch views, move the 3D camera, scrub and play the timeline, draw paths on the Path Map, and change the list filters.
  - Each step shows as it happens, and every answer shows the tokens it used.
  - Uses Claude (Sonnet 5.5 by default; Opus 5.5 and Haiku 5.5 available) with your own Anthropic API key. The key is encrypted by Windows and used only by the app's background process; the page never sees it.
- The Data tab layout adapts when the assistant panel is open.

## v1.5.0
- **New sci-fi HUD interface**: the whole app is restyled as a tactical display, with near-black teal panels, cyan line work, amber highlights, corner-bracket frames, segmented meters, chamfered buttons and tabs, a faint grid and scanlines.
- **New type**: Rajdhani for labels and headings, Share Tech Mono for every readout (bundled, SIL OFL 1.1).
- **Status bar** along the bottom: data source, object count, next pass, current view, graphics level with frame rate, and UTC clock.
- **Launch screen**: HUD corner frame, live telemetry (UTC, Julian Date, build, link status), a rotating reticle and a diamond start button.
- **Path map**: HUD grid that moves with the map, a reticle on Earth, monospaced labels and a cyan/amber palette.
- All features, controls and shortcuts are unchanged.

## v1.4.0
- **Photoreal Earth**: new 4K day and night maps. City lights appear on the night side, terrain relief catches low sunlight, and the sun glints off oceans only. Clouds drift and cast shadows, and light turns warm along the day/night line.
- **Real atmosphere glow**: a thin blue limb on the day side, an orange band at sunrise and sunset, and a bright halo when the Sun is behind Earth.
- **Cinematic look**: HDR rendering with bloom (Sun, city lights, ocean glint), a lens flare that fades when Earth or the Moon covers the Sun, plus subtle colour grading, vignette and film grain.
- **Graphics setting** (3D View ▸ Graphics): Auto, Low, Medium, High, Ultra. Auto picks a level from your graphics card and lowers it if the frame rate drops. The current frame rate is shown under the setting.

## v1.3.0
- **Launch screen**: a starry night with a drifting Milky Way and shooting stars. Press the arrow (or Enter / →) to warp into the app. Data loads in the background, and the screen shows when it's ready.
- **Hover to learn**: every unit and short form (LD, au, km/s, PHA, MOID, RA/Dec, v∞, 3σ, H, orbit classes, orbital elements…) shows its full form and meaning when you point at it.
- **Friendlier list**: Upcoming and Passed groups, relative times ("in 4 days", "2 days ago"), a NEXT badge on the soonest pass, and a legend for the closeness bar.
- **About is now a tab**: an app overview, then credits for every data source, algorithm, library and image, then the developer profile.
- **Help & shortcuts** (? button or ? key): Ctrl+1…5 tabs, ↑/↓ objects, Ctrl+F search, F5 refresh.

## v1.2.0
- **Space-themed title bar**: custom window controls. Minimize sets the Moon below the horizon, Maximize expands the orbits (they pull in again to Restore), and Close sends a star supernova. Twinkling stars, an occasional shooting star, and a glow that follows the cursor.
- Click the NEO Tracker logo to open the File / View / Help menu.
- **About**: app info and a short profile of the developer, from the About button or Help ▸ About.

## v1.1.0
- **In-app updates**: the version button (top right) checks GitHub Releases. Installed copies download and install updates in one click.
- **Units tab**: every abbreviation, unit, constant and formula the app uses, plus a worked example for the selected object.
- **3D loading screen**: a rotating Moon shows each loading step when you switch objects.
- Each object is fetched once even when several views ask for it; the 3D model builds faster.

## v1.0.0
- First version: close-approach list, object details, 3D encounter view (Earth / Chase / Cockpit cameras), path map, CSV export, offline cache and demo data.
