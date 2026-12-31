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
  const pakoPath = path.join(docsDir, 'vendor', 'pako.min.js');
  const qrPath = path.join(docsDir, 'vendor', 'qrcode.js');
  const jsQrPath = path.join(docsDir, 'vendor', 'jsQR.js');
  const lanBridgePath = path.join(docsDir, 'lan', 'lan_bridge.js');

  const mainJsValid =
    fs.existsSync(mainJsPath) &&
    fs.readFileSync(mainJsPath, 'utf8').includes('./ui/web_chess_game.js');

  const needsBuild =
    !mainJsValid ||
    !fs.existsSync(controllerPath) ||
    !fs.existsSync(coreGamePath) ||
    !fs.existsSync(puzzlesPath) ||
    !fs.existsSync(wasmPath) ||
    !fs.existsSync(pakoPath) ||
    !fs.existsSync(qrPath) ||
    !fs.existsSync(jsQrPath) ||
    !fs.existsSync(lanBridgePath);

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

// Optional in-memory LanBridge signaling mailbox (/api/signal/*)
const SIGNAL_TTL_MS = 60 * 1000;
const MAX_ROOMS = 200;
const MAX_PEERS_PER_ROOM = 16;
const MAX_QUEUE_PER_PEER = 50;
const MAX_PAYLOAD_CHARS = 32 * 1024;
const ROOM_KEY_RE = /^[a-f0-9]{16,64}$/i;
const PEER_ID_RE = /^[a-zA-Z0-9_-]{4,48}$/;
const ALLOWED_SIGNAL_TYPES = new Set([
  'reconnect-request',
  'offer',
  'answer',
  'candidate',
]);

/** @type {Map<string, Map<string, Array<{ fromPeerId: string, toPeerId: string, signalType: string, payload: unknown, ts: number }>>>} */
const signalRooms = new Map();

function pruneExpiredSignals(now = Date.now()) {
  for (const [roomKey, peerMap] of signalRooms.entries()) {
    for (const [peerId, queue] of peerMap.entries()) {
      const kept = queue.filter((msg) => now - msg.ts <= SIGNAL_TTL_MS);
      if (kept.length === 0) {
        peerMap.delete(peerId);
      } else if (kept.length !== queue.length) {
        peerMap.set(peerId, kept);
      }
    }
    if (peerMap.size === 0) {
      signalRooms.delete(roomKey);
    }
  }
}

const signalPruneTimer = setInterval(() => pruneExpiredSignals(), 30 * 1000);
if (typeof signalPruneTimer.unref === 'function') {
  signalPruneTimer.unref();
}

app.use('/api/signal', express.json({ limit: '64kb' }));
app.use('/api/signal', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

app.get('/api/signal/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/signal/send', (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object') {
    return res.status(400).json({ error: 'Invalid request body' });
  }

  const roomKey = typeof body.roomKey === 'string' ? body.roomKey.toLowerCase() : '';
  const fromPeerId = typeof body.fromPeerId === 'string' ? body.fromPeerId : '';
  const toPeerId = typeof body.toPeerId === 'string' ? body.toPeerId : '';
  const signalType = typeof body.signalType === 'string' ? body.signalType : '';
  const payload = body.payload;

  if (!ROOM_KEY_RE.test(roomKey)) {
    return res.status(400).json({ error: 'Invalid roomKey' });
  }
  if (!PEER_ID_RE.test(fromPeerId) || !PEER_ID_RE.test(toPeerId)) {
    return res.status(400).json({ error: 'Invalid peerId' });
  }
  if (!ALLOWED_SIGNAL_TYPES.has(signalType)) {
    return res.status(400).json({ error: 'Invalid signalType' });
  }

  let serializedLen = 0;
  try {
    serializedLen = JSON.stringify(payload ?? null).length;
  } catch {
    return res.status(400).json({ error: 'Unserializable payload' });
  }
  if (serializedLen > MAX_PAYLOAD_CHARS) {
    return res.status(413).json({ error: 'Payload too large' });
  }

  const now = Date.now();
  pruneExpiredSignals(now);

  let peerMap = signalRooms.get(roomKey);
  if (!peerMap) {
    if (signalRooms.size >= MAX_ROOMS) {
      return res.status(429).json({ error: 'Mailbox capacity reached' });
    }
    peerMap = new Map();
    signalRooms.set(roomKey, peerMap);
  }

  let queue = peerMap.get(toPeerId);
  if (!queue) {
    if (peerMap.size >= MAX_PEERS_PER_ROOM) {
      return res.status(429).json({ error: 'Room peer capacity reached' });
    }
    queue = [];
    peerMap.set(toPeerId, queue);
  }

  if (queue.length >= MAX_QUEUE_PER_PEER) {
    queue.shift();
  }

  queue.push({ fromPeerId, toPeerId, signalType, payload: payload ?? null, ts: now });
  return res.json({ ok: true, queued: queue.length });
});

app.get('/api/signal/poll', (req, res) => {
  const roomKey = typeof req.query.roomKey === 'string' ? req.query.roomKey.toLowerCase() : '';
  const peerId = typeof req.query.peerId === 'string' ? req.query.peerId : '';

  if (!ROOM_KEY_RE.test(roomKey) || !PEER_ID_RE.test(peerId)) {
    return res.status(400).json({ error: 'Invalid roomKey or peerId' });
  }

  const now = Date.now();
  pruneExpiredSignals(now);

  const peerMap = signalRooms.get(roomKey);
  if (!peerMap) {
    return res.json({ signals: [] });
  }
  const queue = peerMap.get(peerId) || [];
  peerMap.delete(peerId);
  if (peerMap.size === 0) {
    signalRooms.delete(roomKey);
  }

  return res.json({ signals: queue });
});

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
