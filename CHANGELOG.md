# Changelog

Each release's notes are taken from its section below, shown on the GitHub Release page and inside the app's update panel.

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
