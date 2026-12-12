// Research export: writes one folder with the results, the methods, references, every JPL response the
// results came from (with its URL, fetch time and SHA-256), and a manifest of checksums for all files.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const safe = (s) => String(s).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80);

// files: [{ path: 'results/x.json', content: string }] from the renderer (paths are relative, sanitised here).
function writePackage(baseDir, { files, appVersion }, api) {
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
  const dir = path.join(baseDir, `NEO-Tracker-research-${stamp}`);
  fs.mkdirSync(dir, { recursive: true });
  const written = [];
  const put = (rel, content) => {
    const parts = rel.split('/').map(safe).filter((p) => p && p !== '..');
    const full = path.join(dir, ...parts);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const buf = Buffer.from(content, 'utf8');
    fs.writeFileSync(full, buf);
    written.push({ path: parts.join('/'), bytes: buf.length, sha256: sha256(buf) });
  };
  for (const f of files || []) put(f.path, String(f.content).replace(/\{\{APP_VERSION\}\}/g, appVersion));

  // Raw JPL data behind the results, exactly as cached, one file per request.
  const prov = api.provenanceLog().map((p) => {
    const data = api.cachedData(p.url);
    const file = `jpl-data/${p.kind}-${p.sha256.slice(0, 12)}.json`;
    if (data != null) put(file, JSON.stringify({ url: p.url, fetchedAt: p.fetchedAt, origin: p.origin, data }, null, 1));
    return { ...p, file: data != null ? file : null };
  });
  put('provenance.json', JSON.stringify({
    note: 'Every NASA/JPL request made in this session. sha256 is of the JSON-serialised response data; origin says whether it came live from JPL or from the local cache.',
    requests: prov,
  }, null, 1));

  const manifest = {
    app: 'NEO Tracker', version: appVersion, createdAt: new Date().toISOString(),
    platform: `${os.platform()} ${os.release()} ${os.arch()}`,
    files: written.slice(),
  };
  const mbuf = Buffer.from(JSON.stringify(manifest, null, 1), 'utf8');
  fs.writeFileSync(path.join(dir, 'manifest.json'), mbuf);
  return { dir, files: written.length + 1, requests: prov.length };
}

module.exports = { writePackage };
