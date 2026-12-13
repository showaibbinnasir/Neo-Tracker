// Pure alert rules (no I/O), so they can be unit tested.
//
// decide(prev, rows, nowJd, cfg) -> { notes, state }
//   prev  : previous state { initialized, seen: { des: { jd, distLD, r24, r1 } } }
//   rows  : upcoming approaches [{ des, name, jd, distLD, distKm, vRel, diameterM, diameterEstimated }]
//   nowJd : current Julian Date
//   cfg   : { thresholdLD, remind24h, remind1h, notifyRevisions }
// Notification kinds: summary (first run), new, revised, remind24, remind1.

const HOUR = 1 / 24;

function fmtIn(days) {
  if (days < 0) return 'passed';
  const h = days * 24;
  if (h < 1) return `in ${Math.max(1, Math.round(h * 60))} min`;
  if (h < 36) return `in ${Math.round(h)} h`;
  return `in ${Math.round(days)} days`;
}

function fmtSize(r) {
  if (r.diameterM == null) return '';
  const s = r.diameterM >= 1000 ? `${(r.diameterM / 1000).toFixed(1)} km` : `${Math.round(r.diameterM)} m`;
  return ` · ${r.diameterEstimated ? '~' : ''}${s}`;
}

const line = (r, now) => `${r.distLD.toFixed(2)} LD (${Math.round(r.distKm).toLocaleString('en-GB')} km) · ${fmtIn(r.jd - now)} · ${r.vRel.toFixed(1)} km/s${fmtSize(r)}`;

function decide(prev, rows, now, cfg) {
  const state = { initialized: true, seen: {} };
  const prevSeen = (prev && prev.seen) || {};
  const notes = [];
  const watch = rows.filter((r) => r.jd >= now - HOUR && r.distLD <= cfg.thresholdLD).sort((a, b) => a.jd - b.jd);

  // Keep memory of recent passes (so a later fetch does not re-announce them).
  for (const [des, s] of Object.entries(prevSeen)) if (s.jd > now - 7) state.seen[des] = { ...s };

  if (!prev || !prev.initialized) {
    for (const r of watch) state.seen[r.des] = { jd: r.jd, distLD: r.distLD, r24: r.jd - now <= 1, r1: r.jd - now <= HOUR };
    const next = watch[0];
    notes.push({
      kind: 'summary', des: next ? next.des : null,
      title: watch.length ? `Watching ${watch.length} close approach${watch.length === 1 ? '' : 'es'} within ${cfg.thresholdLD} LD` : `No passes within ${cfg.thresholdLD} LD right now`,
      body: next ? `Next: ${next.name} · ${line(next, now)}` : 'NEO Tracker will alert you when a new one is listed.',
    });
    return { notes, state };
  }

  for (const r of watch) {
    const s = prevSeen[r.des];
    const samePass = s && Math.abs(s.jd - r.jd) < 3;
    if (!samePass) {
      notes.push({ kind: 'new', des: r.des, title: `New close approach: ${r.name}`, body: line(r, now) });
      // If it is already within 24 h (or 1 h), the "new" alert stands in for that reminder.
      state.seen[r.des] = { jd: r.jd, distLD: r.distLD, r24: r.jd - now <= 1, r1: r.jd - now <= HOUR };
      continue;
    }
    const cur = { ...s, jd: r.jd, distLD: r.distLD };
    if (cfg.notifyRevisions) {
      const dChange = Math.abs(r.distLD - s.distLD) / Math.max(s.distLD, 1e-6);
      const tChange = Math.abs(r.jd - s.jd);
      if (dChange > 0.15 || tChange > HOUR) {
        const parts = [];
        if (dChange > 0.15) parts.push(`distance ${s.distLD.toFixed(2)} → ${r.distLD.toFixed(2)} LD`);
        if (tChange > HOUR) parts.push(`time moved by ${Math.round(tChange * 24 * 10) / 10} h`);
        notes.push({ kind: 'revised', des: r.des, title: `Updated orbit: ${r.name}`, body: `${parts.join(', ')}. Now ${line(r, now)}` });
      }
    }
    const left = r.jd - now;
    if (cfg.remind1h && !s.r1 && left > 0 && left <= HOUR) {
      notes.push({ kind: 'remind1', des: r.des, title: `Passing now: ${r.name}`, body: line(r, now) });
      cur.r1 = true; cur.r24 = true;
    } else if (cfg.remind24h && !s.r24 && left > HOUR && left <= 1) {
      notes.push({ kind: 'remind24', des: r.des, title: `Within 24 h: ${r.name}`, body: line(r, now) });
      cur.r24 = true;
    }
    state.seen[r.des] = cur;
  }
  return { notes, state };
}

module.exports = { decide, fmtIn };
