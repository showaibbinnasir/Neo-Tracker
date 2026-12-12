// "Ask & Show" assistant: chat panel, tool definitions and tool executors.
// The model runs in the main process (main/agent.js); every tool it calls is executed here with the app's
// own data functions (NASA/JPL) and 3D/path-map controls, so answers are grounded in the same data the app shows.
import { loadApproaches, loadDetails, normalizeApproach, fmtKm, estimateDiameterKm } from './data.js';
import { LD_KM, AU_KM, EARTH_R, nowJd, fmtUtc, fmtDuration, eclToRaDec, fmtRa, fmtDec, vlen, vsub, moonGeo } from './astro.js';
import { TERMS, annotate } from './glossary.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (x, d = 1) => (x == null || !isFinite(x) ? null : Number(Number(x).toFixed(d)));

const SPEEDS = { '1x': 1, '1min/s': 60, '10min/s': 600, '1h/s': 3600, '6h/s': 21600, '1day/s': 86400 };
const desProp = { designation: { type: 'string', description: 'Designation or name, e.g. "2024 YR4", "99942", "Apophis", or a name from the list.' } };

// ---------------------------------------------------------------- tool definitions (sent to the model)
export const TOOLS = [
  {
    name: 'list_close_approaches',
    description: 'Fetch Earth close approaches of asteroids and comets from NASA/JPL Close-Approach Data. Use for "closest/biggest/fastest this week/month", "what passed recently", counts. Rows include time (UTC), miss distance, speed, size and whether it has passed.',
    input_schema: { type: 'object', properties: {
      days_ahead: { type: 'integer', minimum: 1, maximum: 3650, description: 'Days into the future (default 30).' },
      days_back: { type: 'integer', minimum: 0, maximum: 3650, description: 'Also include this many past days (default 0).' },
      max_distance_ld: { type: 'number', minimum: 0.01, maximum: 100, description: 'Largest miss distance in lunar distances (default 10).' },
      sort_by: { type: 'string', enum: ['date', 'distance', 'size', 'speed'], description: 'Default date.' },
      limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Rows to return (default 15).' },
    } },
  },
  {
    name: 'get_object_details',
    description: "One object's orbit, physical data and hazard classification (JPL Small-Body Database), plus its listed Earth close approaches (1900-2200, within 0.2 au).",
    input_schema: { type: 'object', properties: { ...desProp }, required: ['designation'] },
  },
  {
    name: 'get_pass_geometry',
    description: "Precise geometry of one Earth pass from JPL Horizons vectors: exact closest-approach time, distance from Earth's centre and above the surface, speed, geocentric ecliptic X/Y/Z and velocity, sky position (RA/Dec), and distance to the Moon then. Without date_utc it uses the next upcoming pass, else the most recent.",
    input_schema: { type: 'object', properties: { ...desProp, date_utc: { type: 'string', description: 'Approximate pass date YYYY-MM-DD if the object has several passes.' } }, required: ['designation'] },
  },
  {
    name: 'get_app_state',
    description: 'What the user sees now: open view, selected object, 3D camera mode and time, live distance, playback, list filters, data source (live, cached or demo).',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'explain_term',
    description: "The app's definition of a unit or abbreviation (LD, au, MOID, PHA, NEO, v∞, 3σ, H, RA, Dec, Apollo, Aten, …).",
    input_schema: { type: 'object', properties: { term: { type: 'string' } }, required: ['term'] },
  },
  {
    name: 'show_object',
    description: 'SHOW: select an object in the app (list, details, 3D, path map), loading it if it is not in the current list.',
    input_schema: { type: 'object', properties: { ...desProp, date_utc: { type: 'string', description: 'Pass date YYYY-MM-DD if several.' } }, required: ['designation'] },
  },
  {
    name: 'open_view',
    description: 'SHOW: switch the main view.',
    input_schema: { type: 'object', properties: { view: { type: 'string', enum: ['data', '3d', 'paths', 'units', 'about'] } }, required: ['view'] },
  },
  {
    name: 'set_camera',
    description: 'SHOW: open the 3D view of the selected object with a camera: earth (orbit around Earth), chase (follow the object, Earth behind it), cockpit (ride on the object looking at Earth).',
    input_schema: { type: 'object', properties: { mode: { type: 'string', enum: ['earth', 'chase', 'cockpit'] } }, required: ['mode'] },
  },
  {
    name: 'set_time',
    description: 'SHOW: move the 3D timeline of the selected object relative to its closest approach (0 = closest, negative = before, range -72 to +72 hours), optionally start playback.',
    input_schema: { type: 'object', properties: {
      hours_from_closest_approach: { type: 'number', minimum: -72, maximum: 72 },
      play: { type: 'boolean' },
      speed: { type: 'string', enum: Object.keys(SPEEDS) },
    }, required: ['hours_from_closest_approach'] },
  },
  {
    name: 'set_playback',
    description: 'SHOW: play or pause the 3D timeline and set its speed.',
    input_schema: { type: 'object', properties: { playing: { type: 'boolean' }, speed: { type: 'string', enum: Object.keys(SPEEDS) } } },
  },
  {
    name: 'show_paths',
    description: 'SHOW: open the Path Map with the paths of the given objects (or of every object in the current list), from the top, side or front.',
    input_schema: { type: 'object', properties: {
      designations: { type: 'array', items: { type: 'string' }, maxItems: 20 },
      projection: { type: 'string', enum: ['top', 'side', 'front'] },
    } },
  },
  {
    name: 'set_list_filter',
    description: 'SHOW: change the sidebar list (time window, maximum distance, sort) and reload it.',
    input_schema: { type: 'object', properties: {
      days: { type: 'integer', enum: [7, 30, 60, 180, 365] },
      max_distance_ld: { type: 'number', enum: [1, 5, 10, 20, 50] },
      sort_by: { type: 'string', enum: ['date', 'dist', 'size', 'speed'] },
    } },
  },
  {
    name: 'set_display',
    description: 'SHOW: toggle the comet coma & tail effect and the 3D labels.',
    input_schema: { type: 'object', properties: { comet: { type: 'boolean' }, labels: { type: 'boolean' } } },
  },
];

function systemPrompt(ctx) {
  return `You are the assistant inside NEO Tracker, a desktop app that tracks asteroids and comets passing close to Earth using NASA/JPL data. You answer questions with real data and can operate the app with SHOW tools (select objects, 3D cameras, timeline, path map).

Rules:
- Every figure you state (distances, dates, speeds, sizes, counts) must come from a tool result in this conversation. Never use memory for figures; if you need one, call a tool.
- Name the source briefly (JPL close-approach data, Small-Body Database, Horizons). If a tool says source is "demo", say clearly that the app is offline and the figures are demo data, not real.
- Sizes marked estimated come from brightness (H): say "about" and give the range.
- Be calm and factual about hazards: a close approach is not an impact, and "potentially hazardous" is a classification, not a prediction. Do not speculate beyond the data.
- If the user asks to see, show, watch, fly, follow, zoom or compare visually, use SHOW tools, then say in one line what is on screen. For pure questions, answer without changing the view; you may offer to show it.
- Keep answers short (usually under 150 words) with the key numbers. Use simple markdown: **bold** and short lists. Give distances in km and lunar distances (LD); times in UTC.
- Current time: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC.

App state now: ${JSON.stringify(appState(ctx))}`;
}

// ---------------------------------------------------------------- helpers
function apRow(a, now = nowJd()) {
  return {
    designation: a.des, name: a.name,
    close_approach_utc: fmtUtc(a.jd).replace(' UTC', ''),
    passed: a.jd < now, time_from_now: fmtDuration(a.jd - now),
    distance_ld: r1(a.distLD, 3), distance_km: Math.round(a.distKm),
    distance_3sigma_km: [Math.round(a.distMinKm), Math.round(a.distMaxKm)],
    time_uncertainty: a.tSigma,
    speed_km_s: r1(a.vRel, 2), v_inf_km_s: r1(a.vInf, 2), H: a.H,
    diameter_m: a.diameterKm != null ? Math.round(a.diameterKm * 1000) : null,
    diameter_estimated: a.diameterEstimated,
    diameter_range_m: a.diameterRange ? a.diameterRange.map((x) => Math.round(x * 1000)) : null,
    demo: !!a.demo,
  };
}

function appState(ctx) {
  const st = ctx.state, v = st.view;
  const s = v && v.state ? v.state() : {};
  return {
    view: st.tab, data_source: st.origin, objects_in_list: st.rows.length,
    list_filter: { days: $('#f-days').value, max_distance_ld: $('#f-ld').value, sort_by: $('#f-sort').value },
    selected: st.selected ? { designation: st.selected.des, name: st.selected.name, close_approach_utc: fmtUtc(st.selected.jd) } : null,
    three_d: s.ready ? {
      camera: s.mode, time_utc: fmtUtc(s.jd, true), hours_from_closest_approach: r1((s.jd - s.caJd) * 24, 2),
      distance_now_km: Math.round(s.dist), playing: s.playing, speed_seconds_per_second: s.speed,
    } : null,
  };
}

const norm = (s) => String(s || '').toLowerCase().replace(/[()\s]+/g, ' ').trim();

// Find an approach by designation or name; fetch from JPL if it is not in the current list.
async function resolveApproach(ctx, query, dateUtc) {
  const q = norm(query);
  const inList = ctx.state.rows.filter((r) => norm(r.des) === q || norm(r.name) === q || norm(r.name).includes(q));
  const pick = (list) => {
    if (!list.length) return null;
    if (dateUtc) {
      const t = Date.parse(dateUtc + 'T12:00:00Z') / 864e5 + 2440587.5;
      return list.slice().sort((a, b) => Math.abs(a.jd - t) - Math.abs(b.jd - t))[0];
    }
    const now = nowJd();
    return list.filter((r) => r.jd >= now).sort((a, b) => a.jd - b.jd)[0] || list.slice().sort((a, b) => b.jd - a.jd)[0];
  };
  const local = pick(inList);
  if (local && (!dateUtc || Math.abs(local.jd - (Date.parse(dateUtc + 'T12:00:00Z') / 864e5 + 2440587.5)) < 3)) return local;
  if (!window.neoApi) throw new Error(`"${query}" is not in the demo list, and the app is offline.`);
  // Name -> designation via SBDB, then all of its Earth approaches via CAD.
  let des = query;
  const sb = await window.neoApi.sbdbLookup(query);
  if (sb.ok && sb.data && sb.data.des) des = sb.data.des;
  else if (!sb.ok && /Ambiguous/.test(sb.error || '')) throw new Error(`"${query}" matches several objects; give the full designation.`);
  const res = await window.neoApi.closeApproaches({ des });
  if (!res.ok) throw new Error(`Could not reach NASA/JPL: ${res.error}`);
  const rows = res.data.rows.map((r) => normalizeApproach({ ...r, fullname: r.fullname || (sb.ok ? sb.data.fullname : r.des) }));
  const found = pick(rows);
  if (!found) throw new Error(`JPL lists no Earth approach within 0.2 au for "${query}".`);
  return found;
}

function ensureInList(ctx, ap) {
  if (!ctx.state.rows.some((r) => r.des === ap.des && Math.abs(r.jd - ap.jd) < 1e-6)) {
    ctx.state.rows = ctx.state.rows.filter((r) => r.des !== ap.des);
    ctx.state.rows.push(ap);
    ctx.state.trajs.delete(ap.des);
    ctx.renderList();
  }
  return ctx.state.rows.find((r) => r.des === ap.des);
}

async function waitFor3d(ctx, ap, timeoutMs = 90000) {
  const t0 = performance.now();
  while (performance.now() - t0 < timeoutMs) {
    const v = ctx.state.view;
    if (v.enc && v.enc.ap.des === ap.des && $('#loading3d').hidden) return true;
    await sleep(150);
  }
  throw new Error('The 3D view took too long to load.');
}

async function selectAndOpen3d(ctx) {
  const ap = ctx.state.selected;
  if (!ap) throw new Error('No object is selected. Use show_object first.');
  if (ctx.state.tab !== '3d') ctx.setTab('3d');
  await waitFor3d(ctx, ap);
  return ap;
}

// ---------------------------------------------------------------- tool executors
const EXEC = {
  async list_close_approaches(ctx, a) {
    const days = a.days_ahead || 30, back = a.days_back || 0, ld = a.max_distance_ld || 10;
    const res = await loadApproaches({ daysAhead: days, daysBack: back, maxLD: ld });
    let rows = res.rows.slice();
    const key = { date: (r) => r.jd, distance: (r) => r.distKm, size: (r) => -(r.diameterKm || 0), speed: (r) => -r.vRel }[a.sort_by || 'date'];
    rows.sort((x, y) => key(x) - key(y));
    const limit = a.limit || 15;
    return {
      source: res.origin, note: res.note || undefined,
      window: { days_back: back, days_ahead: days, max_distance_ld: ld }, total: rows.length,
      rows: rows.slice(0, limit).map((r) => apRow(r)),
      summary: `${rows.length} approaches · ${back ? `${back} d back, ` : ''}${days} d ahead · ≤ ${ld} LD`,
    };
  },

  async get_object_details(ctx, a) {
    const ap = await resolveApproach(ctx, a.designation).catch(() => null);
    const base = ap || { des: a.designation, demo: !window.neoApi };
    const det = await loadDetails(base);
    if (det.error) return { error: det.error };
    let approaches = [];
    if (!det.demo && window.neoApi) {
      const res = await window.neoApi.closeApproaches({ des: det.des || base.des });
      if (res.ok) {
        const now = nowJd();
        const all = res.data.rows.map(normalizeApproach);
        const past = all.filter((r) => r.jd < now).slice(-3), future = all.filter((r) => r.jd >= now).slice(0, 9);
        approaches = [...past, ...future].map((r) => ({ close_approach_utc: fmtUtc(r.jd).replace(' UTC', ''), passed: r.jd < now, distance_ld: r1(r.distLD, 3), distance_km: Math.round(r.distKm), speed_km_s: r1(r.vRel, 2) }));
      }
    } else if (ap) approaches = [apRow(ap)];
    const o = det.orbit || {};
    return {
      source: det.demo ? 'demo' : 'JPL SBDB', name: det.fullname, designation: det.des || base.des,
      kind: det.kind && det.kind.startsWith('c') ? 'comet' : 'asteroid',
      orbit_class: det.orbitClass, near_earth_object: det.neo, potentially_hazardous: det.pha,
      earth_moid: o.moid != null ? { au: o.moid, km: Math.round(o.moid * AU_KM), ld: r1((o.moid * AU_KM) / LD_KM, 3) } : null,
      observed: { first: o.firstObs, last: o.lastObs, observations: o.nObs, orbit_uncertainty_code: o.conditionCode },
      elements: Object.fromEntries((o.elementList || []).map((e) => [e.name, `${e.value}${e.units ? ' ' + e.units : ''}`])),
      physical: Object.fromEntries(Object.entries(det.phys || {}).map(([k, v]) => [k, `${v.value}${v.units ? ' ' + v.units : ''}`])),
      earth_approaches: approaches,
      summary: `${det.fullname || base.des}${det.pha ? ' · PHA' : ''}`,
    };
  },

  async get_pass_geometry(ctx, a) {
    const ap = await resolveApproach(ctx, a.designation, a.date_utc);
    const det = await ctx.getDetails(ap);
    const traj = await ctx.getTraj(ap, det);
    const ca = traj.ca;
    const rd = eclToRaDec(ca.p);
    return {
      source: traj.source, source_note: traj.note, designation: ap.des, name: ap.name,
      closest_approach_utc: fmtUtc(ca.jd, true).replace(' UTC', ''),
      distance_km: Math.round(ca.dist), distance_ld: r1(ca.dist / LD_KM, 3), height_above_surface_km: Math.round(ca.dist - EARTH_R),
      speed_km_s: r1(vlen(ca.v), 2),
      position_km_geocentric_ecliptic_j2000: ca.p.map(Math.round), velocity_km_s: ca.v.map((x) => r1(x, 3)),
      sky_position: { ra: fmtRa(rd.ra), dec: fmtDec(rd.dec) },
      distance_to_moon_km: Math.round(vlen(vsub(ca.p, moonGeo(ca.jd)))),
      jpl_cad_nominal_distance_km: Math.round(ap.distKm), jpl_cad_3sigma_km: [Math.round(ap.distMinKm), Math.round(ap.distMaxKm)], time_uncertainty: ap.tSigma,
      size: ap.diameterKm != null ? { diameter_m: Math.round(ap.diameterKm * 1000), estimated: ap.diameterEstimated, range_m: ap.diameterRange && ap.diameterRange.map((x) => Math.round(x * 1000)) } : null,
      demo: !!ap.demo,
      summary: `${ap.name} · ${fmtKm(ca.dist)} at ${fmtUtc(ca.jd)}`,
    };
  },

  async get_app_state(ctx) { return { ...appState(ctx), summary: 'read the current view' }; },

  async explain_term(ctx, a) {
    const t = String(a.term || '').trim();
    const key = TERMS[t] ? t : Object.keys(TERMS).find((k) => k.toLowerCase() === t.toLowerCase() || k === 'el:' + t);
    if (!key) return { found: false, note: 'Not in the app glossary; the Units tab lists all units and formulas.', summary: `“${t}”: not in glossary` };
    const [full, meaning] = TERMS[key];
    return { term: key.replace(/^el:/, ''), full_form: full, meaning, summary: `${key.replace(/^el:/, '')} = ${full}` };
  },

  async show_object(ctx, a) {
    const ap = ensureInList(ctx, await resolveApproach(ctx, a.designation, a.date_utc));
    if (ctx.state.tab === 'units' || ctx.state.tab === 'about') ctx.setTab('data');
    await ctx.select(ap);
    const el = document.querySelector(`#list .item[data-des="${CSS.escape(ap.des)}"]`);
    if (el) el.scrollIntoView({ block: 'nearest' });
    return { selected: ap.name, designation: ap.des, close_approach_utc: fmtUtc(ap.jd), view: ctx.state.tab, summary: `Selected ${ap.name}` };
  },

  async open_view(ctx, a) {
    ctx.setTab(a.view);
    if (a.view === '3d' && ctx.state.selected) await waitFor3d(ctx, ctx.state.selected);
    return { view: a.view, summary: `Opened ${({ data: 'Data', '3d': '3D View', paths: 'Path Map', units: 'Units', about: 'About' })[a.view]}` };
  },

  async set_camera(ctx, a) {
    const ap = await selectAndOpen3d(ctx);
    ctx.state.view.setCameraMode(a.mode, true);
    return { camera: a.mode, object: ap.name, summary: `Camera → ${a.mode}` };
  },

  async set_time(ctx, a) {
    const ap = await selectAndOpen3d(ctx);
    const v = ctx.state.view;
    const h = Math.max(-72, Math.min(72, Number(a.hours_from_closest_approach) || 0));
    v.setTime(v.caJd + h / 24);
    if (a.speed) { v.setSpeed(SPEEDS[a.speed]); $('#sel-speed').value = String(SPEEDS[a.speed]); }
    if (a.play != null) v.setPlaying(!!a.play);
    const s = v.state();
    return { object: ap.name, time_utc: fmtUtc(s.jd, true), hours_from_closest_approach: h, distance_now_km: Math.round(s.dist), playing: s.playing, summary: `Time → ${h === 0 ? 'closest approach' : `${h > 0 ? '+' : ''}${h} h`}` };
  },

  async set_playback(ctx, a) {
    await selectAndOpen3d(ctx);
    const v = ctx.state.view;
    if (a.speed) { v.setSpeed(SPEEDS[a.speed]); $('#sel-speed').value = String(SPEEDS[a.speed]); }
    if (a.playing != null) v.setPlaying(!!a.playing);
    return { playing: v.playing, speed_seconds_per_second: v.speed, summary: `${v.playing ? 'Playing' : 'Paused'}${a.speed ? ` · ${a.speed}` : ''}` };
  },

  async show_paths(ctx, a) {
    let items;
    if (a.designations && a.designations.length) {
      items = [];
      for (const d of a.designations) {
        const ap = ensureInList(ctx, await resolveApproach(ctx, d));
        await ctx.getTraj(ap, await ctx.getDetails(ap));
        items.push(ap);
      }
      if (items[0]) await ctx.select(items[0]);
    } else {
      await ctx.loadAllPaths();
      items = ctx.state.rows;
    }
    ctx.setTab('paths');
    if (a.projection) document.querySelector(`#proj [data-proj="${a.projection}"]`).click();
    ctx.syncPaths(); ctx.state.paths.fit(false);
    return { paths_shown: items.length, projection: a.projection || 'top', summary: `Path Map · ${items.length} path${items.length === 1 ? '' : 's'}` };
  },

  async set_list_filter(ctx, a) {
    if (a.days) $('#f-days').value = String(a.days);
    if (a.max_distance_ld) $('#f-ld').value = String(a.max_distance_ld);
    if (a.sort_by) $('#f-sort').value = a.sort_by;
    await ctx.refresh(false);
    return { objects_in_list: ctx.state.rows.length, data_source: ctx.state.origin, summary: `List: ${$('#f-days').selectedOptions[0].text} · ≤ ${$('#f-ld').value} LD` };
  },

  async set_display(ctx, a) {
    const v = ctx.state.view;
    if (a.comet != null) { v.setCometEffects(!!a.comet); $('#chk-comet').checked = !!a.comet; }
    if (a.labels != null) { v.showLabels = !!a.labels; $('#chk-labels').checked = !!a.labels; }
    return { comet: v.cometOn, labels: v.showLabels, summary: 'Display updated' };
  },
};

// Short, human labels for the step chips.
function stepLabel(name, a) {
  switch (name) {
    case 'list_close_approaches': return `Fetching close approaches · ${a.days_back ? `${a.days_back} d back · ` : ''}${a.days_ahead || 30} d ahead · ≤ ${a.max_distance_ld || 10} LD`;
    case 'get_object_details': return `Looking up ${a.designation} (orbit & physical data)`;
    case 'get_pass_geometry': return `Computing pass geometry for ${a.designation}`;
    case 'get_app_state': return 'Reading what is on screen';
    case 'explain_term': return `Glossary: ${a.term}`;
    case 'show_object': return `Selecting ${a.designation}`;
    case 'open_view': return `Opening ${a.view}`;
    case 'set_camera': return `Camera → ${a.mode}`;
    case 'set_time': return `Timeline → ${a.hours_from_closest_approach === 0 ? 'closest approach' : `${a.hours_from_closest_approach} h`}${a.play ? ' · play' : ''}`;
    case 'set_playback': return a.playing === false ? 'Pausing' : `Playing${a.speed ? ` at ${a.speed}` : ''}`;
    case 'show_paths': return `Drawing paths${a.designations ? ` (${a.designations.length})` : ''}`;
    case 'set_list_filter': return 'Changing the list filter';
    case 'set_display': return 'Changing display options';
    default: return name;
  }
}

// ---------------------------------------------------------------- minimal markdown
function md(text) {
  const lines = esc(text).split('\n');
  let html = '', list = null;
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/(^|\s)\*(\S.+?)\*(?=\s|$|[.,;:!?])/g, '$1<i>$2</i>');
  for (const raw of lines) {
    const l = raw.trimEnd();
    const ul = l.match(/^\s*[-•*]\s+(.*)$/), ol = l.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ul || ol) {
      const tag = ul ? 'ul' : 'ol';
      if (list !== tag) { if (list) html += `</${list}>`; html += `<${tag}>`; list = tag; }
      html += `<li>${inline((ul || ol)[1])}</li>`; continue;
    }
    if (list) { html += `</${list}>`; list = null; }
    if (/^#{1,4}\s/.test(l)) html += `<p class="h">${inline(l.replace(/^#+\s/, ''))}</p>`;
    else if (l.trim()) html += `<p>${inline(l)}</p>`;
  }
  if (list) html += `</${list}>`;
  return html;
}

// ---------------------------------------------------------------- panel
const SUGGESTIONS = [
  "What's the closest asteroid passing Earth this month?",
  'Show me the next close approach from the asteroid in cockpit view',
  'Which upcoming objects are bigger than 100 m?',
  'Compare the three closest passes on the path map',
  'What does MOID mean for the selected object?',
  'Play the selected pass from 6 hours before, 1 hour per second',
];

export function initAssistant(ctx) {
  const panel = $('#assistant'), log = $('#as-log'), input = $('#as-input'), sendBtn = $('#as-send');
  const api = window.neoApi && window.neoApi.agent;
  let busy = false, cur = null, status = null;

  const open = (on = panel.hidden) => {
    panel.hidden = !on;
    document.body.classList.toggle('assistant-open', on);
    $('#btn-ask').classList.toggle('active', on);
    if (on) { refreshStatus(); setTimeout(() => input.focus(), 50); }
  };
  $('#btn-ask').addEventListener('click', () => open());
  $('#as-close').addEventListener('click', () => open(false));
  window.addEventListener('keydown', (e) => {
    if (document.body.classList.contains('launching')) return;
    if (e.ctrlKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); open(); }
    if (e.key === 'Escape' && !panel.hidden && document.activeElement === input && !busy) open(false);
  });

  if (!api) {
    log.innerHTML = '<div class="as-empty"><p>The assistant runs in the desktop app (it needs your Anthropic API key, stored securely by Windows).</p></div>';
    input.disabled = true; sendBtn.disabled = true; return;
  }

  async function refreshStatus() {
    status = await api.status();
    const sel = $('#as-model');
    if (!sel.options.length) sel.innerHTML = status.models.map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join('');
    sel.value = status.model;
    $('#as-key-state').textContent = status.hasKey ? `Key saved (${status.keyHint})${status.encrypted ? ' · encrypted by Windows' : ' · this session only'}` : 'No key saved';
    $('#as-key-clear').hidden = !status.hasKey;
    if (!status.hasKey) showSettings(true);
    if (!log.childElementCount) renderEmpty();
  }

  function renderEmpty() {
    log.innerHTML = `<div class="as-empty">
      <div class="as-emblem"><span class="logo"></span></div>
      <p><b>Ask about any close approach.</b> Answers use live NASA/JPL data, and I can drive the app to show you.</p>
      <div class="as-sugs">${SUGGESTIONS.map((s) => `<button class="as-sug" data-q="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    </div>`;
    log.querySelectorAll('.as-sug').forEach((b) => b.addEventListener('click', () => { input.value = b.dataset.q; send(); }));
  }

  function showSettings(on) { $('#as-settings').hidden = !on; }
  $('#as-gear').addEventListener('click', () => showSettings($('#as-settings').hidden));
  $('#as-key-save').addEventListener('click', async () => {
    const k = $('#as-key').value.trim();
    if (!/^sk-ant-/.test(k)) { $('#as-key-state').textContent = 'That doesn\'t look like an Anthropic key (it starts with sk-ant-).'; return; }
    const r = await api.setKey(k); $('#as-key').value = '';
    await refreshStatus();
    if (r.ok) { showSettings(false); ctx.toast(r.stored === 'encrypted' ? 'API key saved (encrypted by Windows).' : 'API key set for this session only (secure storage unavailable).'); }
  });
  $('#as-key-clear').addEventListener('click', async () => { await api.clearKey(); await refreshStatus(); });
  $('#as-model').addEventListener('change', (e) => api.setModel(e.target.value));
  $('#as-new').addEventListener('click', async () => { if (busy) return; await api.reset(); log.innerHTML = ''; renderEmpty(); });

  // Tool calls from the main process
  api.onTool(async ({ callId, name, input: args }) => {
    let result;
    try {
      const fn = EXEC[name];
      result = fn ? await fn(ctx, args || {}) : { error: `Unknown tool ${name}` };
    } catch (err) { result = { error: String(err.message || err) }; }
    api.toolResult(callId, result);
  });

  api.onEvent((evt) => {
    if (!cur) return;
    const steps = cur.querySelector('.as-steps'), body = cur.querySelector('.as-body');
    if (evt.type === 'thinking') cur.classList.add('thinking');
    if (evt.type === 'note') steps.insertAdjacentHTML('beforeend', `<div class="as-note">${md(evt.text)}</div>`);
    if (evt.type === 'tool') {
      cur.classList.remove('thinking');
      steps.insertAdjacentHTML('beforeend', `<div class="as-step run" data-id="${esc(evt.id)}"><i></i><span>${esc(stepLabel(evt.name, evt.input || {}))}</span></div>`);
    }
    if (evt.type === 'tool_done') {
      const st = steps.querySelector(`[data-id="${CSS.escape(evt.id)}"]`);
      if (st) { st.classList.remove('run'); st.classList.add(evt.ok ? 'ok' : 'fail'); if (evt.summary) st.querySelector('span').textContent = evt.summary; }
    }
    if (evt.type === 'answer' || evt.type === 'error' || evt.type === 'cancelled') {
      cur.classList.remove('thinking');
      if (evt.type === 'answer') {
        body.insertAdjacentHTML('beforeend', md(evt.text));
        if (evt.usage) cur.insertAdjacentHTML('beforeend', `<div class="as-meta">${esc(evt.model.replace('claude-', ''))} · ${evt.usage.input.toLocaleString()} in / ${evt.usage.output.toLocaleString()} out tokens</div>`);
      } else body.insertAdjacentHTML('beforeend', `<p class="as-err">${esc(evt.text)}</p>`);
      annotate(body);
      done();
    }
    log.scrollTop = log.scrollHeight;
  });

  function done() { busy = false; cur = null; sendBtn.textContent = 'Send'; sendBtn.classList.remove('stop'); input.disabled = false; input.focus(); }

  async function send() {
    if (busy) { api.cancel(); return; }
    const text = input.value.trim();
    if (!text) return;
    if (!status || !status.hasKey) { await refreshStatus(); if (!status.hasKey) { showSettings(true); return; } }
    const empty = log.querySelector('.as-empty'); if (empty) empty.remove();
    log.insertAdjacentHTML('beforeend', `<div class="as-msg user">${esc(text)}</div>`);
    log.insertAdjacentHTML('beforeend', '<div class="as-msg bot thinking"><div class="as-steps"></div><div class="as-body"></div><div class="as-dots"><i></i><i></i><i></i></div></div>');
    cur = log.lastElementChild; input.value = ''; autoSize();
    busy = true; sendBtn.textContent = 'Stop'; sendBtn.classList.add('stop');
    log.scrollTop = log.scrollHeight;
    const r = await api.ask(text, TOOLS, systemPrompt(ctx));
    if (!r.ok && cur) { cur.classList.remove('thinking'); cur.querySelector('.as-body').insertAdjacentHTML('beforeend', `<p class="as-err">${esc(r.error)}</p>`); done(); }
  }

  sendBtn.addEventListener('click', send);
  const autoSize = () => { input.style.height = 'auto'; input.style.height = Math.min(140, input.scrollHeight) + 'px'; };
  input.addEventListener('input', autoSize);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });

  return { open };
}

export const _test = { md, stepLabel, apRow };
