const express = require('express');
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');

const docsDir = path.join(__dirname, 'docs');
const ortDistDir = path.join(__dirname, 'node_modules', 'onnxruntime-web', 'dist');

function ensureDocsBuilt() {
  const mainJsPath = path.join(docsDir, 'main.js');
  const controllerPath = path.join(docsDir, 'ui', 'web_chess_game.js');
  const coreGamePath = path.join(docsDir, 'core', 'chess_game.js');
  const puzzlesPath = path.join(docsDir, 'core', 'puzzles.js');
  const wasmPath = path.join(docsDir, 'ort-wasm-simd-threaded.wasm');

  const mainJsValid =
    fs.existsSync(mainJsPath) &&
    fs.readFileSync(mainJsPath, 'utf8').includes('./ui/web_chess_game.js');

  const needsBuild =
    !mainJsValid ||
    !fs.existsSync(controllerPath) ||
    !fs.existsSync(coreGamePath) ||
    !fs.existsSync(puzzlesPath) ||
    !fs.existsSync(wasmPath);

  if (needsBuild) {
    console.log('[server] docs/ build artifacts missing or stale — running npm run build...');
    try {
      execSync('npm run build', { cwd: __dirname, stdio: 'inherit' });
    } catch (err) {
      console.error('[server] Build failed during startup:', err);
    }
  }
}

ensureDocsBuilt();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

// Match vercel.json cache policy for service worker, HTML/app modules, and model/wasm assets
app.use((req, res, next) => {
  if (req.path === '/sw.js' || req.path === '/' || req.path === '/index.html') {
    res.setHeader('Cache-Control', 'no-cache');
  } else if (/\.(onnx|wasm)$/i.test(req.path)) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  }
  next();
});

// Serve ONNX Runtime WASM binaries directly from node_modules if not yet copied into docs/
app.get(/^\/ort-wasm[^/]*\.(wasm|mjs)$/, (req, res, next) => {
  const filename = path.basename(req.path);
  const docsCandidate = path.join(docsDir, filename);
  if (fs.existsSync(docsCandidate)) {
    return next();
  }
  const ortCandidate = path.join(ortDistDir, filename);
  if (fs.existsSync(ortCandidate)) {
    if (filename.endsWith('.wasm')) {
      res.type('application/wasm');
    } else if (filename.endsWith('.mjs')) {
      res.type('application/javascript');
    }
    return res.sendFile(ortCandidate);
  }
  return next();
});

app.use(
  express.static(docsDir, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.wasm')) {
        res.setHeader('Content-Type', 'application/wasm');
      } else if (filePath.endsWith('.mjs')) {
        res.setHeader('Content-Type', 'application/javascript');
      } else if (filePath.endsWith('.onnx')) {
        res.setHeader('Content-Type', 'application/octet-stream');
      } else if (filePath.endsWith('.html') || filePath.endsWith('sw.js')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  })
);

app.listen(PORT, HOST, () => {
  console.log(`Chess server running at http://${HOST}:${PORT}`);
});
