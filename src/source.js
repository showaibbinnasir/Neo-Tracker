// Which agency's data the whole app shows: 'nasa' (NASA/JPL) or 'esa' (ESA NEO Coordination Centre).
// The choice is shared with the main process so background alerts use the same source.
const KEY = 'neo.source';
let current = 'nasa';
try { current = localStorage.getItem(KEY) === 'esa' ? 'esa' : 'nasa'; } catch (_) { /* storage unavailable */ }
const listeners = new Set();

export const SOURCES = {
  nasa: { id: 'nasa', short: 'NASA/JPL', long: 'NASA Jet Propulsion Laboratory', list: 'JPL CAD', orbit: 'JPL SBDB', traj: 'JPL Horizons', risk: 'JPL Sentry', url: (des) => `https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${encodeURIComponent(des)}` },
  esa: { id: 'esa', short: 'ESA', long: 'ESA NEO Coordination Centre', list: 'ESA NEOCC', orbit: 'ESA NEOCC (Aegis)', traj: 'ESA NEOCC ephemerides', risk: 'ESA risk list', url: (des) => `https://neo.ssa.esa.int/search-for-asteroids?sum=1&des=${encodeURIComponent(String(des).replace(/\s+/g, ''))}` },
};

export const getSource = () => current;
export const src = () => SOURCES[current];
export function onSourceChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export async function setSource(s) {
  const next = s === 'esa' ? 'esa' : 'nasa';
  try { localStorage.setItem(KEY, next); } catch (_) { /* ignore */ }
  if (typeof window !== 'undefined' && window.neoApi && window.neoApi.source) {
    try { await window.neoApi.source.set(next); } catch (_) { /* ignore */ }
  }
  if (next === current) return;
  current = next;
  for (const fn of listeners) { try { fn(current); } catch (e) { console.error(e); } }
}

// Align the main process with the stored choice at start-up.
export async function initSource() {
  if (typeof window !== 'undefined' && window.neoApi && window.neoApi.source) {
    try { await window.neoApi.source.set(current); } catch (_) { /* ignore */ }
  }
  return current;
}
