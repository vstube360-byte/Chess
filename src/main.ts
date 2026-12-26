import { WebChessGame } from "./ui/web_chess_game.js";
import { initOfflineSupport } from "./pwa/offline_cache.js";

const boardContainer: HTMLElement | null = document.querySelector(".board-container");
if (boardContainer) {
    new WebChessGame(boardContainer);
}

if (typeof window !== "undefined") {
    if (document.readyState === "loading") {
        window.addEventListener("DOMContentLoaded", initOfflineSupport);
    } else {
        initOfflineSupport();
    }
}
