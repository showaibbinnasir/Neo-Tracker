"""Make the app's Milky Way photo textures from NASA SVS "Deep Star Maps 2020" (starmap_2020_*.exr).

Source: NASA/Goddard Space Flight Center Scientific Visualization Studio, Deep Star Maps 2020 (SVS 4851),
        plotted from 1.7 billion stars in Gaia DR2 (ESA/Gaia/DPAC, CC BY-SA 3.0 IGO), Hipparcos-2 and Tycho-2.

Steps
  1. Read the EXR: plate carrée, J2000, centred on RA 0h with RA increasing to the LEFT, linear light.
  2. Erase every star the app draws itself (the 41,411 XHIP stars in src/sky-data.js, to magnitude 8), so they
     are not drawn twice: each disc (radius from its magnitude, widened by 1/cos(dec)) is filled with pixels
     drawn at random from a ring around it, which keeps the grain of the faint stars. Fainter stars and the
     Milky Way glow stay.
  3. Flip so RA runs -180°..+180° left to right (the app's convention), tone map with an asinh curve, store with
     a 1/2.2 gamma as JPEG at 8K, 4K and 2K. The shader undoes the gamma.

Usage: python tools/milkyway_from_nasa.py starmap_2020_8k.exr assets/sky
"""
import base64, json, os, re, sys
import numpy as np
import OpenEXR, Imath
from PIL import Image

src, outdir = sys.argv[1], sys.argv[2]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

exr = OpenEXR.InputFile(src)
dw = exr.header()['dataWindow']
W, H = dw.max.x - dw.min.x + 1, dw.max.y - dw.min.y + 1
pt = Imath.PixelType(Imath.PixelType.FLOAT)
rgb = np.stack([np.frombuffer(exr.channel(c, pt), dtype=np.float32).reshape(H, W) for c in 'RGB'], axis=-1).copy()
rgb = np.nan_to_num(np.maximum(rgb, 0))

# --- 2. erase catalogue stars ---------------------------------------------------------------------
data = open(os.path.join(root, 'src', 'sky-data.js'), encoding='utf-8').read()
q = np.frombuffer(base64.b64decode(re.search(r"STARS = '([^']+)'", data).group(1)), np.int16).reshape(-1, 4)
ra, dec, mag = q[:, 0] / 180.0, q[:, 1] / 360.0, q[:, 2] / 1000.0
scale = W / 8192.0
xs = (0.5 - ra / 360.0) % 1.0 * W
ys = (90.0 - dec) / 180.0 * H
rng = np.random.default_rng(4851)
for i in np.argsort(mag):  # brightest first, so rings of fainter neighbours are already clean
    m = mag[i]
    r = max(2.5, 3.0 + 1.05 * (7.5 - m)) * (1.25 if m < 1 else 1.0) * scale
    rx = min(r / max(np.cos(np.radians(dec[i])), 0.05), W / 8)
    ox, oy = int(np.ceil(rx * (1 + 7 * scale / r))) + 1, int(np.ceil(r + 7 * scale)) + 1
    cx, cy = xs[i], ys[i]
    x0, y0 = int(cx) - ox, max(0, int(cy) - oy)
    y1 = min(H, int(cy) + oy + 1)
    cols = np.arange(x0, int(cx) + ox + 1) % W
    rows = np.arange(y0, y1)
    if not len(rows): continue
    dx = ((x0 + np.arange(len(cols))) + 0.5 - cx)[None, :] / rx
    dy = (rows + 0.5 - cy)[:, None] / r
    d = np.hypot(dx, dy)
    patch = rgb[np.ix_(rows, cols)]
    ring = (d > 1.0 + 3 * scale / r) & (d < 1.0 + 7 * scale / r)
    inner = d <= 1.0
    if ring.sum() < 4 or not inner.any(): continue
    pool = patch[ring]
    patch[inner] = pool[rng.integers(0, len(pool), int(inner.sum()))]
    rgb[np.ix_(rows, cols)] = patch

# --- 3. orient, tone map, save --------------------------------------------------------------------
rgb = rgb[:, ::-1, :]
L = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
pct = {p: float(np.percentile(L, p)) for p in (1, 10, 50, 90, 99, 99.9, 99.99)}
# Black point at the darkest sky, white point at the brightest star clouds near the galactic centre.
b0 = pct[10]
s = pct[99.99]
k = 4.0
Lb = np.maximum(L - b0, 0)
y = np.arcsinh(Lb / (s - b0) * k) / np.arcsinh(k)
ratio = (y / np.maximum(L, 1e-12))[..., None]
out = np.clip(rgb * ratio, 0, 1) ** (1 / 2.2)  # colour from the source, brightness from the curve
img = Image.fromarray((out * 255 + 0.5).astype(np.uint8), 'RGB')

os.makedirs(outdir, exist_ok=True)
for name, w in (('8k', 8192), ('4k', 4096), ('2k', 2048)):
    im = img if img.width == w else img.resize((w, w // 2), Image.LANCZOS)
    im.save(os.path.join(outdir, f'milkyway_{name}.jpg'), quality=82 if name == '8k' else 88, subsampling=2)
json.dump({'source': os.path.basename(src), 'width': int(W), 'height': int(H), 'stars_removed': int(len(mag)),
           'luminance_percentiles_after_removal': pct, 'black_point': b0, 'white_point': s, 'asinh_k': k},
          open(os.path.join(outdir, 'milkyway_stats.json'), 'w'), indent=1)
print('done', W, H, pct)
