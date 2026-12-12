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
│ asteroidModel.js procedural rock / comet / OBJ        │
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

## 6. Ask & Show assistant (v1.6)
```
Page (src/assistant.js)                 Background process (main/agent.js)           Anthropic API
  chat panel ── ask(text, tools, system) ──► loop: POST /v1/messages ───────────────►  Claude
                                            ◄── tool_use(name, input) ◄─────────────
  run tool with the app's own functions ◄── agent:tool
  (JPL data, 3D view, path map)  ── result ─► tool_result ─────────────────────────►
  step chips / answer           ◄── agent:event (thinking, tool, tool_done, answer)
```
- 13 tools. Data: list_close_approaches, get_object_details, get_pass_geometry, get_app_state, explain_term. Show: show_object, open_view, set_camera, set_time, set_playback, show_paths, set_list_filter, set_display.
- The system prompt requires every figure to come from a tool result, names the data source, flags demo data and estimated sizes, and keeps the tone calm about hazards.
- Key handling: Electron safeStorage (Windows DPAPI), kept only in the background process. Without secure storage the key is held for the session only and never written in plain text.
- Testing: NEO_AGENT_URL points the loop at a local mock of the Messages API (scripts in the dev workspace). This exercises the headers, tool schemas, the multi-round loop, the tools running in the app and the UI.
