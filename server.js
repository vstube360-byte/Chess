const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const docsDir = path.join(__dirname, 'docs');
const ortDistDir = path.join(__dirname, 'node_modules', 'onnxruntime-web', 'dist');

// Match vercel.json cache policy for service worker and model/wasm assets
app.use((req, res, next) => {
  if (req.path === '/sw.js') {
    res.setHeader('Cache-Control', 'no-cache');
  } else if (/\.(onnx|wasm)$/i.test(req.path)) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  }
  next();
});

// Serve ONNX Runtime WASM binaries directly from node_modules when not checked into docs/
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
      }
    },
  })
);

app.listen(PORT, HOST, () => {
  console.log(`Chess server running at http://${HOST}:${PORT}`);
});
