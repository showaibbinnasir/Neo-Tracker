// Graphics quality presets, the saved choice, and the "Auto" choice.
export const PRESETS = {
  low:    { label: 'Low',    pixelRatio: 1.0,  post: false, bloom: false, flare: false, grade: false, tex: 2048, aniso: 4,  samples: 0, bloomStrength: 0, starMag: 6.0, mwTex: '2k' },
  medium: { label: 'Medium', pixelRatio: 1.25, post: true,  bloom: true,  flare: false, grade: true,  tex: 2048, aniso: 8,  samples: 2, bloomStrength: 0.55, starMag: 6.8, mwTex: '4k' },
  high:   { label: 'High',   pixelRatio: 1.5,  post: true,  bloom: true,  flare: true,  grade: true,  tex: 4096, aniso: 8,  samples: 4, bloomStrength: 0.65, starMag: 7.6, mwTex: '8k' },
  ultra:  { label: 'Ultra',  pixelRatio: 2.0,  post: true,  bloom: true,  flare: true,  grade: true,  tex: 4096, aniso: 16, samples: 4, bloomStrength: 0.75, starMag: 8.0, mwTex: '8k' },
};
export const ORDER = ['low', 'medium', 'high', 'ultra'];
const KEY = 'neo.graphics';

export function loadChoice() {
  try { const v = localStorage.getItem(KEY); if (v === 'auto' || PRESETS[v]) return v; } catch (_) { /* storage unavailable */ }
  return 'auto';
}
export function saveChoice(v) { try { localStorage.setItem(KEY, v); } catch (_) { /* ignore */ } }

// Starting level for Auto, from the GPU's name.
export function detectLevel(renderer) {
  let name = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  } catch (_) { /* ignore */ }
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return { level: 'low', gpu: name };
  if (/intel|mali|adreno|powervr|apple m1(?!\s*(pro|max|ultra))/i.test(name)) return { level: 'medium', gpu: name };
  return { level: 'high', gpu: name };
}

// Tracks frame rate; in Auto it steps the level down if the view stays below the target.
export class FpsWatch {
  constructor(onDrop) {
    this.onDrop = onDrop;
    this.frames = 0; this.t0 = performance.now(); this.fps = 0; this.slow = 0; this.grace = 0;
  }
  reset(graceSeconds = 6) { this.frames = 0; this.t0 = performance.now(); this.slow = 0; this.grace = graceSeconds; }
  tick(auto) {
    this.frames++;
    const now = performance.now();
    if (now - this.t0 < 1000) return;
    this.fps = (this.frames * 1000) / (now - this.t0);
    this.frames = 0; this.t0 = now;
    if (this.grace > 0) { this.grace--; return; }
    if (!auto) return;
    this.slow = this.fps < 28 ? this.slow + 1 : 0;
    if (this.slow >= 4) { this.slow = 0; this.onDrop(); }
  }
}
