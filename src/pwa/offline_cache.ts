import { maiaEngine, CACHE_NAME } from "../ai/maia_engine.js";

const OFFLINE_FLAG_KEY = "chess_offline_complete_v12";

export const OFFLINE_ASSETS: { url: string; label: string }[] = [
    { url: "./index.html", label: "App Shell" },
    { url: "./style.css", label: "Stylesheet" },
    { url: "./manifest.json", label: "Web Manifest" },
    { url: "./icon.png", label: "App Icon" },
    { url: "./chessboard.png", label: "Chessboard Texture" },
    { url: "./main.js", label: "Core App Script" },
    { url: "./core/analysis_board.js", label: "Board Analyzer" },
    { url: "./core/board_builder.js", label: "Board Builder" },
    { url: "./core/board_position.js", label: "Coordinates" },
    { url: "./core/chess_clock.js", label: "Chess Clock" },
    { url: "./core/chess_game.js", label: "Chess Rules Engine" },
    { url: "./core/fen_codec.js", label: "FEN Codec" },
    { url: "./core/move_tracker.js", label: "Move Tracker" },
    { url: "./core/notation.js", label: "Algebraic Notation" },
    { url: "./core/observer.js", label: "Observer Module" },
    { url: "./core/piece.js", label: "Piece Base" },
    { url: "./core/puzzles.js", label: "Puzzles & Presets" },
    { url: "./core/subject.js", label: "Subject Module" },
    { url: "./pieces/bishop.js", label: "Bishop Logic" },
    { url: "./pieces/empty_piece.js", label: "Empty Square Logic" },
    { url: "./pieces/king.js", label: "King Logic" },
    { url: "./pieces/knight.js", label: "Knight Logic" },
    { url: "./pieces/pawn.js", label: "Pawn Logic" },
    { url: "./pieces/queen.js", label: "Queen Logic" },
    { url: "./pieces/rook.js", label: "Rook Logic" },
    { url: "./ai/ai_player.js", label: "AI Controller" },
    { url: "./ai/bot_profiles.js", label: "Bot Profiles" },
    { url: "./ai/evaluation.js", label: "Position Evaluator" },
    { url: "./ai/maia_engine.js", label: "Maia Neural Engine" },
    { url: "./ai/maia_policy.js", label: "Maia Policy Encoder" },
    { url: "./ai/opening_book.js", label: "Opening Book" },
    { url: "./ai/search_engine.js", label: "Search Engine" },
    { url: "./lan/codec.js", label: "LAN Signal Codec" },
    { url: "./lan/file_storage.js", label: "LAN File Storage" },
    { url: "./lan/file_transfer.js", label: "LAN File Transfer" },
    { url: "./lan/keep_alive.js", label: "LAN Keep-Alive" },
    { url: "./lan/lan_bridge.js", label: "LanBridge Mesh Engine" },
    { url: "./lan/signaling.js", label: "LAN Signaling Hub" },
    { url: "./lan/storage.js", label: "LAN Pairing Storage" },
    { url: "./lan/types.js", label: "LAN Types" },
    { url: "./ui/board_element.js", label: "Board Renderer" },
    { url: "./ui/dom_controls.js", label: "DOM Controls" },
    { url: "./ui/end_card.js", label: "Game End Dialog" },
    { url: "./ui/freeform_editor.js", label: "Freeform Editor" },
    { url: "./ui/hud_renderer.js", label: "HUD Renderer" },
    { url: "./ui/lan_controller.js", label: "LAN Match Controller" },
    { url: "./ui/lan_panel.js", label: "LAN Panel UI" },
    { url: "./ui/modals_panel.js", label: "Modals Manager" },
    { url: "./ui/promotion_card.js", label: "Promotion Dialog" },
    { url: "./ui/puzzle_mode.js", label: "Puzzle Mode" },
    { url: "./ui/sound_effects.js", label: "Sound Synthesizer" },
    { url: "./ui/storage.js", label: "Local Storage" },
    { url: "./ui/web_chess_game.js", label: "Game Controller" },
    { url: "./pwa/offline_cache.js", label: "Offline Cache Manager" },
    { url: "./vendor/pako.min.js", label: "Pako Zlib Compression" },
    { url: "./vendor/qrcode.js", label: "QR Generator" },
    { url: "./vendor/jsQR.js", label: "QR Scanner" },
    { url: "./assets/bishop_b.png", label: "Piece Assets" },
    { url: "./assets/bishop_w.png", label: "Piece Assets" },
    { url: "./assets/king_b.png", label: "Piece Assets" },
    { url: "./assets/king_b_check.png", label: "Piece Assets" },
    { url: "./assets/king_w.png", label: "Piece Assets" },
    { url: "./assets/king_w_check.png", label: "Piece Assets" },
    { url: "./assets/knight_b.png", label: "Piece Assets" },
    { url: "./assets/knight_w.png", label: "Piece Assets" },
    { url: "./assets/pawn_b.png", label: "Piece Assets" },
    { url: "./assets/pawn_w.png", label: "Piece Assets" },
    { url: "./assets/queen_b.png", label: "Piece Assets" },
    { url: "./assets/queen_w.png", label: "Piece Assets" },
    { url: "./assets/rook_b.png", label: "Piece Assets" },
    { url: "./assets/rook_w.png", label: "Piece Assets" },
    { url: "./assets/red_circle.svg", label: "Board Markers" },
    { url: "./ort.min.js", label: "ONNX Runtime JS" },
    { url: "./ort-wasm-simd-threaded.mjs", label: "ONNX WASM Loader" },
    { url: "./ort-wasm-simd-threaded.wasm", label: "ONNX WASM Binary" },
    { url: "./stockfish.js", label: "Stockfish 3000 Engine" },
    { url: "./models/maia-1100.onnx", label: "Maia 1100 Neural Net" },
    { url: "./models/maia-1300.onnx", label: "Maia 1300 Neural Net" },
    { url: "./models/maia-1500.onnx", label: "Maia 1500 Neural Net" },
    { url: "./models/maia-1700.onnx", label: "Maia 1700 Neural Net" },
    { url: "./models/maia-1900.onnx", label: "Maia 1900 Neural Net" }
];

async function isEverythingCached(): Promise<boolean> {
    if (typeof window === "undefined" || !("caches" in window)) return false;
    try {
        if (localStorage.getItem(OFFLINE_FLAG_KEY) !== "true") return false;
        const cache = await window.caches.open(CACHE_NAME);
        const requiredCheckUrls = [
            "./index.html",
            "./ort-wasm-simd-threaded.wasm",
            "./stockfish.js",
            "./ui/web_chess_game.js",
            "./models/maia-1100.onnx",
            "./models/maia-1300.onnx",
            "./models/maia-1500.onnx",
            "./models/maia-1700.onnx",
            "./models/maia-1900.onnx"
        ];
        for (const url of requiredCheckUrls) {
            const match = await cache.match(url, { ignoreSearch: true });
            if (!match) return false;
        }
        return true;
    } catch {
        return false;
    }
}

export async function downloadAllForOffline(): Promise<void> {
    const offlineBox = document.getElementById("offline-box");
    const btnLoad = document.getElementById("btn-load-offline");
    const progressContainer = document.getElementById("offline-progress-container");
    const progressLabel = document.getElementById("offline-progress-label");
    const progressPct = document.getElementById("offline-progress-pct");
    const progressBar = document.getElementById("offline-progress-bar");

    if (btnLoad) btnLoad.style.display = "none";
    if (progressContainer) progressContainer.style.display = "flex";

    try {
        if ("serviceWorker" in navigator) {
            await navigator.serviceWorker.register("./sw.js").catch(() => {});
        }
        if (navigator.storage && navigator.storage.persist) {
            await navigator.storage.persist().catch(() => {});
        }

        const cache = await window.caches.open(CACHE_NAME);
        const total = OFFLINE_ASSETS.length;

        for (let i = 0; i < total; i++) {
            const item = OFFLINE_ASSETS[i];
            const pct = Math.round((i / total) * 100);
            if (progressLabel) progressLabel.innerText = `Caching ${item.label} (${i + 1}/${total})...`;
            if (progressPct) progressPct.innerText = `${pct}%`;
            if (progressBar) progressBar.style.width = `${pct}%`;

            const existing = await cache.match(item.url, { ignoreSearch: true });
            if (!existing) {
                const response = await fetch(item.url, { cache: "no-cache" });
                if (!response || !response.ok) {
                    throw new Error(`Failed to fetch ${item.url}`);
                }
                await cache.put(item.url, response.clone());
                if (item.url === "./index.html") {
                    await cache.put("./", response.clone());
                }
            }
        }

        if (progressLabel) progressLabel.innerText = "Warming Maia 1500 neural net...";
        if (progressPct) progressPct.innerText = "99%";
        if (progressBar) progressBar.style.width = "99%";

        await maiaEngine.loadModel("1500").catch(() => {});
        localStorage.setItem(OFFLINE_FLAG_KEY, "true");

        if (progressLabel) progressLabel.innerText = "Offline cache complete!";
        if (progressPct) progressPct.innerText = "100%";
        if (progressBar) progressBar.style.width = "100%";

        setTimeout(() => {
            if (offlineBox) {
                offlineBox.style.display = "none";
                offlineBox.remove();
            }
        }, 650);
    } catch {
        if (progressLabel) progressLabel.innerText = "Cache interrupted — tap to retry";
        if (btnLoad) {
            btnLoad.style.display = "block";
            btnLoad.innerText = "Retry Offline Download";
        }
    }
}

export async function initOfflineSupport(): Promise<void> {
    const offlineBox = document.getElementById("offline-box");
    const btnLoad = document.getElementById("btn-load-offline");

    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    const alreadyCached = await isEverythingCached();
    if (alreadyCached) {
        if (offlineBox) {
            offlineBox.style.display = "none";
            offlineBox.remove();
        }
        maiaEngine.loadModel("1500").catch(() => {});
        return;
    }

    if (btnLoad) {
        btnLoad.addEventListener("click", () => {
            downloadAllForOffline();
        });
    }
}
