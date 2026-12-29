const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const ortDistDir = path.join(rootDir, 'node_modules', 'onnxruntime-web', 'dist');
const docsDir = path.join(rootDir, 'docs');

const FILES = [
  'ort.min.js',
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm',
];

if (!fs.existsSync(ortDistDir)) {
  console.warn('[sync-ort] onnxruntime-web/dist not found; skipping copy.');
  process.exit(0);
}

fs.mkdirSync(docsDir, { recursive: true });

for (const name of FILES) {
  const src = path.join(ortDistDir, name);
  const dest = path.join(docsDir, name);
  if (!fs.existsSync(src)) {
    throw new Error(`[sync-ort] Missing required ONNX Runtime file: ${src}`);
  }

  let shouldCopy = true;
  if (fs.existsSync(dest)) {
    const srcStat = fs.statSync(src);
    const destStat = fs.statSync(dest);
    if (srcStat.size === destStat.size) {
      shouldCopy = !fs.readFileSync(src).equals(fs.readFileSync(dest));
    }
  }

  if (shouldCopy) {
    fs.copyFileSync(src, dest);
    console.log(`[sync-ort] Copied ${name} -> docs/${name}`);
  }
}
