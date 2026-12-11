// Copies the three.js files the app needs into src/vendor (run automatically after npm install).
const fs = require('fs');
const path = require('path');
const T = path.join(__dirname, 'node_modules', 'three');
const OUT = path.join(__dirname, 'src', 'vendor');
const files = {
  'build/three.module.js': 'three.module.js',
  'build/three.core.js': 'three.core.js',
  'examples/jsm/controls/OrbitControls.js': 'addons/controls/OrbitControls.js',
  'examples/jsm/loaders/OBJLoader.js': 'addons/loaders/OBJLoader.js',
  'examples/jsm/utils/BufferGeometryUtils.js': 'addons/utils/BufferGeometryUtils.js',
  // post-processing (bloom, output, custom passes)
  'examples/jsm/postprocessing/EffectComposer.js': 'addons/postprocessing/EffectComposer.js',
  'examples/jsm/postprocessing/Pass.js': 'addons/postprocessing/Pass.js',
  'examples/jsm/postprocessing/ShaderPass.js': 'addons/postprocessing/ShaderPass.js',
  'examples/jsm/postprocessing/MaskPass.js': 'addons/postprocessing/MaskPass.js',
  'examples/jsm/postprocessing/UnrealBloomPass.js': 'addons/postprocessing/UnrealBloomPass.js',
  'examples/jsm/postprocessing/OutputPass.js': 'addons/postprocessing/OutputPass.js',
  'examples/jsm/shaders/CopyShader.js': 'addons/shaders/CopyShader.js',
  'examples/jsm/shaders/LuminosityHighPassShader.js': 'addons/shaders/LuminosityHighPassShader.js',
  'examples/jsm/shaders/OutputShader.js': 'addons/shaders/OutputShader.js',
  'LICENSE': 'THREE-LICENSE.txt',
};
for (const [src, dst] of Object.entries(files)) {
  const to = path.join(OUT, dst);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(T, src), to);
}
console.log('three.js vendored into src/vendor');
