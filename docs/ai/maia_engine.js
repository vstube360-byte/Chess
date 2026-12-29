// Maia Chess Neural Network Engine & Lazy Stockfish Worker Wrapper
// Powered by ONNX Runtime Web & Lc0 / Maia Neural Network Weights
import { encodeFenHistory, decodePolicyOutput, } from "./maia_policy.js";
export const CACHE_NAME = "chess-offline-cache-v11";
export class MaiaEngine {
    constructor() {
        this.sessions = new Map();
        this.loading = new Map();
        this.stockfishWorker = null;
        this.stockfishReady = false;
        this.stockfishReadyPromise = null;
        this.stockfishSkill = null;
        this.stockfishContempt = null;
        this.activeRequestChain = Promise.resolve();
    }
    getOrtRuntime() {
        if (typeof window !== "undefined" && window.ort) {
            return window.ort;
        }
        return null;
    }
    ensureStockfish() {
        if (this.stockfishReady && this.stockfishWorker) {
            return Promise.resolve(true);
        }
        if (this.stockfishReadyPromise) {
            return this.stockfishReadyPromise;
        }
        if (typeof Worker === "undefined") {
            return Promise.resolve(false);
        }
        this.stockfishReadyPromise = new Promise((resolve) => {
            try {
                const worker = new Worker("stockfish.js");
                this.stockfishWorker = worker;
                let settled = false;
                const finish = (ok) => {
                    if (settled)
                        return;
                    settled = true;
                    clearTimeout(initTimer);
                    this.stockfishReady = ok;
                    if (!ok) {
                        this.stockfishReadyPromise = null;
                    }
                    resolve(ok);
                };
                const initTimer = setTimeout(() => finish(false), 6000);
                const onInitMessage = (e) => {
                    const msg = String(e.data);
                    if (msg === "readyok") {
                        worker.removeEventListener("message", onInitMessage);
                        finish(true);
                    }
                    else if (msg === "uciok") {
                        worker.postMessage("isready");
                    }
                };
                worker.addEventListener("message", onInitMessage);
                worker.addEventListener("error", () => {
                    worker.removeEventListener("message", onInitMessage);
                    finish(false);
                });
                worker.postMessage("uci");
            }
            catch (e) {
                console.warn("Stockfish worker could not be initialized:", e);
                this.stockfishReadyPromise = null;
                resolve(false);
            }
        });
        return this.stockfishReadyPromise;
    }
    enqueueStockfish(task) {
        const next = this.activeRequestChain.then(task, task);
        this.activeRequestChain = next.catch(() => { });
        return next;
    }
    async loadModel(rating) {
        if (this.sessions.has(rating)) {
            return this.sessions.get(rating);
        }
        const existingLoad = this.loading.get(rating);
        if (existingLoad) {
            return existingLoad;
        }
        const loadPromise = (async () => {
            const ortRuntime = this.getOrtRuntime();
            if (!ortRuntime) {
                throw new Error("ONNX Runtime not loaded");
            }
            ortRuntime.env.wasm.numThreads = 1;
            ortRuntime.env.wasm.wasmPaths = "./";
            const modelPaths = [
                "./models/maia-" + rating + ".onnx",
                "models/maia-" + rating + ".onnx",
                "/models/maia-" + rating + ".onnx",
            ];
            let session = null;
            let lastErr = null;
            for (const p of modelPaths) {
                try {
                    const providers = [];
                    if (typeof navigator !== "undefined" && "gpu" in navigator) {
                        providers.push("webgpu");
                    }
                    providers.push("wasm");
                    let modelSource = p;
                    if (typeof window !== "undefined" && "caches" in window) {
                        try {
                            const cache = await window.caches.open(CACHE_NAME);
                            let cachedRes = await cache.match(p, { ignoreSearch: true });
                            if (!cachedRes) {
                                const netRes = await fetch(p);
                                if (netRes && netRes.ok) {
                                    await cache.put(p, netRes.clone());
                                    cachedRes = netRes;
                                }
                            }
                            if (cachedRes) {
                                modelSource = await cachedRes.arrayBuffer();
                            }
                        }
                        catch {
                            // Fallback to direct path if Cache API is restricted
                        }
                    }
                    session = await ortRuntime.InferenceSession.create(modelSource, { executionProviders: providers });
                    if (session)
                        break;
                }
                catch (err) {
                    lastErr = err;
                }
            }
            if (!session) {
                throw lastErr || new Error("Failed to load Maia model " + rating);
            }
            this.sessions.set(rating, session);
            return session;
        })();
        this.loading.set(rating, loadPromise);
        try {
            return await loadPromise;
        }
        finally {
            this.loading.delete(rating);
        }
    }
    async warmCache() {
        if (typeof window === "undefined" || !("caches" in window))
            return;
        try {
            const cache = await window.caches.open(CACHE_NAME);
            const ratings = ["1500", "1100", "1300", "1700", "1900"];
            for (const r of ratings) {
                const url = "./models/maia-" + r + ".onnx";
                const match = await cache.match(url, { ignoreSearch: true });
                if (!match) {
                    const res = await fetch(url);
                    if (res && res.ok) {
                        await cache.put(url, res);
                    }
                }
            }
            await this.loadModel("1500");
        }
        catch {
            // Ignore background warmup errors
        }
    }
    getLegalUciMoves(game) {
        const turn = game.getTurnPlayer();
        const list = [];
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = game.boardState[r][c];
                if (p && p.colour === turn) {
                    for (const dest of p.possibleMoves) {
                        const from = String.fromCharCode(97 + p.j) + (8 - p.i);
                        const to = String.fromCharCode(97 + dest.j) + (8 - dest.i);
                        if (p.name === "pawn" && (dest.i === 0 || dest.i === 7)) {
                            ["q", "r", "b", "n"].forEach(promo => {
                                list.push({ piece: p, destination: dest, uci: from + to + promo });
                            });
                        }
                        else {
                            list.push({ piece: p, destination: dest, uci: from + to });
                        }
                    }
                }
            }
        }
        return list;
    }
    async analyzeWithStockfish(game, moveTimeMs = 1500, skillLevel = 20, contempt = 20) {
        const legalMoves = this.getLegalUciMoves(game);
        if (legalMoves.length === 0)
            return null;
        return this.enqueueStockfish(async () => {
            const ready = await this.ensureStockfish();
            const worker = this.stockfishWorker;
            if (!ready || !worker)
                return null;
            const clampedSkill = Math.max(0, Math.min(20, Math.round(skillLevel)));
            if (this.stockfishSkill !== clampedSkill) {
                worker.postMessage(`setoption name Skill Level value ${clampedSkill}`);
                this.stockfishSkill = clampedSkill;
            }
            const clampedContempt = Math.max(-100, Math.min(100, Math.round(contempt)));
            if (this.stockfishContempt !== clampedContempt) {
                worker.postMessage(`setoption name Contempt value ${clampedContempt}`);
                this.stockfishContempt = clampedContempt;
            }
            const fen = game.toFEN
                ? game.toFEN()
                : "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
            const turnIsBlack = game.getTurnPlayer() === "b";
            return new Promise((resolve) => {
                let settled = false;
                let timeoutId = null;
                let scoreCp = null;
                let mateIn = null;
                let depth = 0;
                let pv = [];
                const finish = (result) => {
                    if (settled)
                        return;
                    settled = true;
                    if (timeoutId !== null) {
                        clearTimeout(timeoutId);
                        timeoutId = null;
                    }
                    worker.removeEventListener("message", handler);
                    resolve(result);
                };
                const handler = (e) => {
                    const msg = String(e.data);
                    if (msg.startsWith("info ") && msg.includes(" score ")) {
                        const depthMatch = msg.match(/\bdepth\s+(\d+)/);
                        if (depthMatch)
                            depth = parseInt(depthMatch[1], 10);
                        const cpMatch = msg.match(/\bscore\s+cp\s+(-?\d+)/);
                        const mateMatch = msg.match(/\bscore\s+mate\s+(-?\d+)/);
                        if (mateMatch) {
                            const rawMate = parseInt(mateMatch[1], 10);
                            mateIn = turnIsBlack ? -rawMate : rawMate;
                            scoreCp = mateIn > 0 ? 15000 - Math.abs(mateIn) : -15000 + Math.abs(mateIn);
                        }
                        else if (cpMatch) {
                            const rawCp = parseInt(cpMatch[1], 10);
                            mateIn = null;
                            scoreCp = turnIsBlack ? -rawCp : rawCp;
                        }
                        const pvIdx = msg.indexOf(" pv ");
                        if (pvIdx !== -1) {
                            pv = msg.slice(pvIdx + 4).trim().split(/\s+/).slice(0, 6);
                        }
                        return;
                    }
                    if (!msg.startsWith("bestmove"))
                        return;
                    const parts = msg.trim().split(/\s+/);
                    const bestUci = parts[1];
                    if (!bestUci || bestUci === "(none)" || bestUci.length < 4) {
                        finish(null);
                        return;
                    }
                    const matched = legalMoves.find(m => m.uci === bestUci) ||
                        legalMoves.find(m => m.uci.startsWith(bestUci.slice(0, 4))) ||
                        null;
                    finish({
                        move: matched,
                        scoreCp,
                        mateIn,
                        depth,
                        pv,
                        source: "stockfish"
                    });
                };
                timeoutId = setTimeout(() => {
                    worker.postMessage("stop");
                    finish(null);
                }, moveTimeMs + 2500);
                worker.addEventListener("message", handler);
                worker.postMessage("position fen " + fen);
                worker.postMessage("go movetime " + moveTimeMs);
            });
        });
    }
    async predictStockfish(game, moveTimeMs = 900, skillLevel = 20, contempt = 20) {
        const res = await this.analyzeWithStockfish(game, moveTimeMs, skillLevel, contempt);
        return res?.move ?? null;
    }
    async predictMove(game, rating = "1500", temperature = 0.2, options) {
        const legalMoves = this.getLegalUciMoves(game);
        if (legalMoves.length === 0)
            return null;
        if (rating === "3000" || rating === "stockfish") {
            try {
                const sfMove = await this.predictStockfish(game, options?.stockfishMoveTimeMs ?? 900, options?.stockfishSkillLevel ?? 20, options?.stockfishContempt ?? 20);
                if (sfMove)
                    return sfMove;
            }
            catch (e) {
                console.warn("Stockfish move failed, using Maia fallback:", e);
            }
        }
        const maiaRating = ["1100", "1300", "1500", "1700", "1900"].includes(rating) ? rating : "1500";
        try {
            const session = await this.loadModel(maiaRating);
            const ortRuntime = this.getOrtRuntime();
            if (!ortRuntime) {
                throw new Error("ONNX Runtime not loaded");
            }
            const fenHistory = game.fenHistory && game.fenHistory.length > 0
                ? game.fenHistory
                : [game.toFEN ? game.toFEN() : "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"];
            const inputPlanes = encodeFenHistory(fenHistory);
            const tensor = new ortRuntime.Tensor("float32", inputPlanes, [1, 112, 8, 8]);
            const res = await session.run({ "/input/planes": tensor });
            const policyLogits = res["/output/policy"].data;
            const isBlack = game.getTurnPlayer() === "b";
            const decoded = decodePolicyOutput(policyLogits, legalMoves, isBlack, temperature);
            if (decoded && decoded.best) {
                return decoded.best;
            }
        }
        catch (err) {
            console.warn("Maia inference failed, falling back:", err);
        }
        return null;
    }
}
export const maiaEngine = new MaiaEngine();
