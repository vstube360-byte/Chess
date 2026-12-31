const CACHE_NAME = "chess-offline-cache-v12";

const PRECACHE_ASSETS = [
    "./",
    "./index.html",
    "./style.css",
    "./manifest.json",
    "./icon.png",
    "./chessboard.png",
    "./ort.min.js",
    "./ort-wasm-simd-threaded.mjs",
    "./ort-wasm-simd-threaded.wasm",
    "./vendor/pako.min.js",
    "./vendor/qrcode.js",
    "./vendor/jsQR.js",
    "./stockfish.js",
    "./main.js",
    "./core/analysis_board.js",
    "./core/board_builder.js",
    "./core/board_position.js",
    "./core/chess_clock.js",
    "./core/chess_game.js",
    "./core/fen_codec.js",
    "./core/move_tracker.js",
    "./core/notation.js",
    "./core/observer.js",
    "./core/piece.js",
    "./core/puzzles.js",
    "./core/subject.js",
    "./pieces/bishop.js",
    "./pieces/empty_piece.js",
    "./pieces/king.js",
    "./pieces/knight.js",
    "./pieces/pawn.js",
    "./pieces/queen.js",
    "./pieces/rook.js",
    "./ai/ai_player.js",
    "./ai/bot_profiles.js",
    "./ai/evaluation.js",
    "./ai/maia_engine.js",
    "./ai/maia_policy.js",
    "./ai/opening_book.js",
    "./ai/search_engine.js",
    "./lan/codec.js",
    "./lan/file_storage.js",
    "./lan/file_transfer.js",
    "./lan/keep_alive.js",
    "./lan/lan_bridge.js",
    "./lan/signaling.js",
    "./lan/storage.js",
    "./lan/types.js",
    "./ui/board_element.js",
    "./ui/dom_controls.js",
    "./ui/end_card.js",
    "./ui/freeform_editor.js",
    "./ui/hud_renderer.js",
    "./ui/lan_controller.js",
    "./ui/lan_panel.js",
    "./ui/modals_panel.js",
    "./ui/promotion_card.js",
    "./ui/puzzle_mode.js",
    "./ui/sound_effects.js",
    "./ui/storage.js",
    "./ui/web_chess_game.js",
    "./pwa/offline_cache.js",
    "./assets/bishop_b.png",
    "./assets/bishop_w.png",
    "./assets/king_b.png",
    "./assets/king_b_check.png",
    "./assets/king_w.png",
    "./assets/king_w_check.png",
    "./assets/knight_b.png",
    "./assets/knight_w.png",
    "./assets/pawn_b.png",
    "./assets/pawn_w.png",
    "./assets/queen_b.png",
    "./assets/queen_w.png",
    "./assets/rook_b.png",
    "./assets/rook_w.png",
    "./assets/red_circle.svg",
    "./models/maia-1100.onnx",
    "./models/maia-1300.onnx",
    "./models/maia-1500.onnx",
    "./models/maia-1700.onnx",
    "./models/maia-1900.onnx"
];

function isHeavyImmutableAsset(pathname) {
    return (
        pathname.endsWith(".onnx") ||
        pathname.endsWith(".wasm") ||
        pathname.endsWith(".png") ||
        pathname.endsWith(".svg") ||
        pathname.endsWith("/stockfish.js") ||
        pathname.endsWith("/ort.min.js") ||
        pathname.endsWith(".mjs")
    );
}

self.addEventListener("install", (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then(async (cache) => {
            await Promise.allSettled(
                PRECACHE_ASSETS.map(async (url) => {
                    try {
                        const match = await cache.match(url);
                        if (!match) {
                            const response = await fetch(url, { cache: "no-cache" });
                            if (response && response.ok) {
                                await cache.put(url, response);
                            }
                        }
                    } catch {
                        // Ignore individual asset error during install
                    }
                })
            );
        })
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys.map((key) => {
                    if (key !== CACHE_NAME) {
                        return caches.delete(key);
                    }
                })
            )
        ).then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (event) => {
    const req = event.request;
    if (req.method !== "GET") return;

    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;
    if (url.pathname.startsWith("/api/")) return;

    event.respondWith(
        caches.open(CACHE_NAME).then(async (cache) => {
            // Heavy binary/image/vendor assets: cache-first for fast offline loading
            if (isHeavyImmutableAsset(url.pathname)) {
                const cached = await cache.match(req, { ignoreSearch: true });
                if (cached) return cached;

                const networkResponse = await fetch(req);
                if (networkResponse && networkResponse.ok) {
                    cache.put(req, networkResponse.clone());
                }
                return networkResponse;
            }

            // App code (HTML, JS, CSS, JSON): network-first so updates never get stuck behind stale caches
            try {
                const networkResponse = await fetch(req, { cache: "no-cache" });
                if (networkResponse && networkResponse.ok) {
                    cache.put(req, networkResponse.clone());
                }
                return networkResponse;
            } catch {
                const cached = await cache.match(req, { ignoreSearch: true });
                if (cached) return cached;
                if (req.mode === "navigate") {
                    const fallback = await cache.match("./index.html");
                    if (fallback) return fallback;
                }
                throw new Error("Offline and not cached: " + req.url);
            }
        })
    );
});
