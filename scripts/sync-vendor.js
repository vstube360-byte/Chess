const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const vendorDir = path.join(rootDir, 'docs', 'vendor');

const VENDOR_FILES = [
  {
    src: path.join(rootDir, 'node_modules', 'pako', 'dist', 'browser', 'pako.umd.min.js'),
    dest: path.join(vendorDir, 'pako.min.js'),
    label: 'pako.min.js',
  },
  {
    src: path.join(rootDir, 'node_modules', 'qrcode-generator', 'dist', 'qrcode.js'),
    dest: path.join(vendorDir, 'qrcode.js'),
    label: 'qrcode.js',
  },
  {
    src: path.join(rootDir, 'node_modules', 'jsqr', 'dist', 'jsQR.js'),
    dest: path.join(vendorDir, 'jsQR.js'),
    label: 'jsQR.js',
  },
];

fs.mkdirSync(vendorDir, { recursive: true });

for (const item of VENDOR_FILES) {
  if (!fs.existsSync(item.src)) {
    console.warn(`[sync-vendor] Missing ${item.src}; skipping.`);
    continue;
  }

  let shouldCopy = true;
  if (fs.existsSync(item.dest)) {
    const srcStat = fs.statSync(item.src);
    const destStat = fs.statSync(item.dest);
    if (srcStat.size === destStat.size) {
      shouldCopy = !fs.readFileSync(item.src).equals(fs.readFileSync(item.dest));
    }
  }

  if (shouldCopy) {
    fs.copyFileSync(item.src, item.dest);
    console.log(`[sync-vendor] Copied ${item.label} -> docs/vendor/${item.label}`);
  }
}
