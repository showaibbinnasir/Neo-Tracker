// Photo of the 3D view: the rendered frame plus a caption band with the app's name and logo, the object,
// the data source, and the date and time of the moment shown in the pass (the scene's clock, not the
// computer's clock). Saved as PNG through the main process (Save dialog), or downloaded in a browser.
import { tdbToUtcJd, jdToDate, fmtDuration, LD_KM } from './astro.js';

let logo = null;
function loadLogo() {
  if (logo) return logo;
  logo = new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = '../assets/icon.png'; });
  return logo;
}

const pad = (n) => String(n).padStart(2, '0');
export function momentText(jdTdb) {
  const d = jdToDate(tdbToUtcJd(jdTdb));
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return {
    date: `${pad(d.getUTCDate())} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`,
    stamp: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}_${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}UTC`,
  };
}

// frame: canvas from View3D.capture(); info: { name, des, jd, caJd, distKm, speedKms, mode, source }
export async function composePhoto(frame, info) {
  const W = frame.width, H = frame.height;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.drawImage(frame, 0, 0);
  const u = Math.max(1, Math.min(W, H) / 720); // scale for any resolution
  const font = (w, px, fam = 'Rajdhani, "Segoe UI", sans-serif') => `${w} ${Math.round(px * u)}px ${fam}`;
  const mono = '"Share Tech Mono", Consolas, monospace';
  const band = 92 * u;
  const grad = g.createLinearGradient(0, H - band * 1.7, 0, H);
  grad.addColorStop(0, 'rgba(2,8,11,0)'); grad.addColorStop(0.45, 'rgba(2,8,11,.72)'); grad.addColorStop(1, 'rgba(2,8,11,.92)');
  g.fillStyle = grad; g.fillRect(0, H - band * 1.7, W, band * 1.7);
  // corner brackets
  g.strokeStyle = 'rgba(159,243,255,.75)'; g.lineWidth = 2 * u;
  const m = 18 * u, L = 34 * u;
  for (const [x, y, sx, sy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) {
    g.beginPath(); g.moveTo(x, y + sy * L); g.lineTo(x, y); g.lineTo(x + sx * L, y); g.stroke();
  }
  // logo + name (bottom left)
  const im = await loadLogo();
  const y0 = H - 30 * u - band * 0.5;
  let x = 40 * u;
  if (im) { const s = 52 * u; g.drawImage(im, x, y0 - s / 2 - 4 * u, s, s); x += s + 14 * u; }
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#ffffff'; g.font = font(700, 30); g.fillText('NEO TRACKER', x, y0 + 2 * u);
  g.fillStyle = 'rgba(159,243,255,.85)'; g.font = font(400, 14, mono);
  g.fillText(`DATA: ${info.source}`, x, y0 + 24 * u);
  // object + moment (bottom right)
  const t = momentText(info.jd);
  g.textAlign = 'right';
  const xr = W - 40 * u;
  g.fillStyle = '#ffffff'; g.font = font(700, 28); g.fillText(String(info.name).toUpperCase(), xr, y0 - 22 * u);
  g.fillStyle = '#f2a03d'; g.font = font(600, 22, mono); g.fillText(`${t.date}  ${t.time}`, xr, y0 + 6 * u);
  g.fillStyle = 'rgba(211,238,243,.85)'; g.font = font(400, 14, mono);
  const ca = info.jd - info.caJd;
  g.fillText(`${(info.distKm / LD_KM).toFixed(3)} LD · ${Math.round(info.distKm).toLocaleString('en-GB')} km · ${info.speedKms.toFixed(2)} km/s · ${Math.abs(ca) < 1 / 86400 ? 'AT CLOSEST APPROACH' : `CA ${fmtDuration(-ca)}`} · ${String(info.mode).toUpperCase()} CAM`, xr, y0 + 28 * u);
  g.textAlign = 'left';
  return { canvas: c, fileName: `NEO-Tracker_${String(info.des).replace(/[^A-Za-z0-9]+/g, '')}_${t.stamp}.png` };
}

export async function savePhoto(canvas, fileName, toast) {
  const dataUrl = canvas.toDataURL('image/png');
  const api = window.neoApi;
  if (api && api.savePhoto) {
    const r = await api.savePhoto({ dataUrl, fileName });
    if (r.ok) toast(`Photo saved: ${r.path}`, 6000);
    else if (!r.canceled) toast(`Could not save the photo: ${r.error}`, 6000);
    return r;
  }
  const a = document.createElement('a'); a.href = dataUrl; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
  toast('Photo downloaded.', 4000);
  return { ok: true };
}
