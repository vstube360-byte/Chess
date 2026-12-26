import type { WebChessGame } from "./web_chess_game.js";
import { CHESS_PUZZLES } from "../core/puzzles.js";
import { BOT_PROFILES } from "../ai/bot_profiles.js";
import { loadBotStats, resetBotStats, loadPuzzleProgress } from "./storage.js";
import { buildFullPGN } from "./hud_renderer.js";

export function openFenPgnModal(controller: WebChessGame): void {
    const modal = document.getElementById("modal-fen-pgn");
    if (!modal) return;

    const fenInput = document.getElementById("input-fen-text") as HTMLInputElement | null;
    const pgnArea = document.getElementById("input-pgn-text") as HTMLTextAreaElement | null;
    const errEl = document.getElementById("fen-error-msg");

    if (fenInput) fenInput.value = controller.game.toFEN();
    if (pgnArea) pgnArea.value = buildFullPGN(controller);
    if (errEl) errEl.textContent = "";

    modal.style.display = "flex";
}

export function openStatsModal(): void {
    const modal = document.getElementById("modal-stats");
    const listEl = document.getElementById("stats-bot-list");
    const summaryEl = document.getElementById("stats-summary");
    if (!modal || !listEl || !summaryEl) return;

    const botStats = loadBotStats();
    const puzzleProgress = loadPuzzleProgress();

    let totalWins = 0;
    let totalLosses = 0;
    let totalDraws = 0;
    const rows: string[] = [];

    for (const [key, profile] of Object.entries(BOT_PROFILES)) {
        const rec = botStats[key];
        if (!rec) continue;
        totalWins += rec.wins;
        totalLosses += rec.losses;
        totalDraws += rec.draws;
        rows.push(
            `<div class="stats-row">
                <span class="stats-bot-name">${profile.name} <small>(${profile.elo})</small></span>
                <span class="stats-record">
                    <span class="rec-win">${rec.wins}W</span>
                    <span class="rec-draw">${rec.draws}D</span>
                    <span class="rec-loss">${rec.losses}L</span>
                </span>
            </div>`
        );
    }

    summaryEl.innerHTML = `
        <div class="stats-kpi"><span>${totalWins}</span><small>Bot Wins</small></div>
        <div class="stats-kpi"><span>${totalLosses}</span><small>Losses</small></div>
        <div class="stats-kpi"><span>${totalDraws}</span><small>Draws</small></div>
        <div class="stats-kpi"><span>${puzzleProgress.rating}</span><small>Puzzle Elo</small></div>
        <div class="stats-kpi"><span>${puzzleProgress.streak}</span><small>Streak</small></div>
        <div class="stats-kpi"><span>${puzzleProgress.solvedIds.length}/${CHESS_PUZZLES.length}</span><small>Solved</small></div>
    `;

    listEl.innerHTML = rows.length > 0
        ? rows.join("")
        : `<div class="stats-empty">Play against any bot to start tracking your record.</div>`;

    modal.style.display = "flex";
}

export function openPuzzlesModal(controller: WebChessGame): void {
    const modal = document.getElementById("modal-puzzles");
    const listEl = document.getElementById("puzzle-list");
    const metaEl = document.getElementById("puzzle-progress-meta");
    if (!modal || !listEl || !metaEl) return;

    const progress = loadPuzzleProgress();
    metaEl.textContent = `Rating ${progress.rating} · Streak ${progress.streak} (Best ${progress.bestStreak}) · ${progress.solvedIds.length}/${CHESS_PUZZLES.length} solved`;

    listEl.innerHTML = "";
    CHESS_PUZZLES.forEach((puzzle, idx) => {
        const solved = progress.solvedIds.includes(puzzle.id);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `puzzle-item${solved ? " solved" : ""}`;
        btn.innerHTML = `
            <div class="puzzle-item-main">
                <span class="puzzle-item-title">${idx + 1}. ${puzzle.title}</span>
                <span class="puzzle-item-theme">${puzzle.theme}</span>
            </div>
            <div class="puzzle-item-right">
                <span class="puzzle-diff diff-${puzzle.difficulty.toLowerCase()}">${puzzle.difficulty}</span>
                ${solved ? '<span class="puzzle-check">✓</span>' : ""}
            </div>
        `;
        btn.addEventListener("click", () => {
            modal.style.display = "none";
            controller.startPuzzle(idx);
        });
        listEl.appendChild(btn);
    });

    modal.style.display = "flex";
}

export function bindExtraModals(controller: WebChessGame): void {
    // FEN / PGN Modal
    const modalFen = document.getElementById("modal-fen-pgn");
    const btnCloseFen = document.getElementById("btn-fen-close");
    const btnCopyFen = document.getElementById("btn-copy-fen");
    const btnLoadFen = document.getElementById("btn-load-fen");
    const btnCopyFullPgn = document.getElementById("btn-copy-full-pgn");
    const fenInput = document.getElementById("input-fen-text") as HTMLInputElement | null;
    const pgnArea = document.getElementById("input-pgn-text") as HTMLTextAreaElement | null;
    const errEl = document.getElementById("fen-error-msg");

    const closeModal = (el: HTMLElement | null) => {
        if (el) el.style.display = "none";
    };

    if (btnCloseFen) btnCloseFen.addEventListener("click", () => closeModal(modalFen));
    if (modalFen) {
        modalFen.addEventListener("click", (e) => {
            if (e.target === modalFen) closeModal(modalFen);
        });
    }
    if (btnCopyFen && fenInput) {
        btnCopyFen.addEventListener("click", () => {
            navigator.clipboard.writeText(fenInput.value.trim()).then(() => {
                const orig = btnCopyFen.textContent;
                btnCopyFen.textContent = "Copied!";
                setTimeout(() => { btnCopyFen.textContent = orig; }, 1400);
            }).catch(() => {});
        });
    }
    if (btnCopyFullPgn && pgnArea) {
        btnCopyFullPgn.addEventListener("click", () => {
            navigator.clipboard.writeText(pgnArea.value.trim()).then(() => {
                const orig = btnCopyFullPgn.textContent;
                btnCopyFullPgn.textContent = "Copied!";
                setTimeout(() => { btnCopyFullPgn.textContent = orig; }, 1400);
            }).catch(() => {});
        });
    }
    if (btnLoadFen && fenInput) {
        btnLoadFen.addEventListener("click", () => {
            const raw = fenInput.value.trim();
            const ok = controller.loadCustomFEN(raw);
            if (ok) {
                closeModal(modalFen);
            } else if (errEl) {
                errEl.textContent = "Invalid FEN string. Make sure all 8 ranks and both kings are valid.";
            }
        });
    }

    // Puzzles Modal
    const modalPuzzles = document.getElementById("modal-puzzles");
    const btnClosePuzzles = document.getElementById("btn-puzzles-close");
    if (btnClosePuzzles) btnClosePuzzles.addEventListener("click", () => closeModal(modalPuzzles));
    if (modalPuzzles) {
        modalPuzzles.addEventListener("click", (e) => {
            if (e.target === modalPuzzles) closeModal(modalPuzzles);
        });
    }

    // Stats Modal
    const modalStats = document.getElementById("modal-stats");
    const btnCloseStats = document.getElementById("btn-stats-close");
    const btnResetStats = document.getElementById("btn-stats-reset");
    if (btnCloseStats) btnCloseStats.addEventListener("click", () => closeModal(modalStats));
    if (modalStats) {
        modalStats.addEventListener("click", (e) => {
            if (e.target === modalStats) closeModal(modalStats);
        });
    }
    if (btnResetStats) {
        btnResetStats.addEventListener("click", () => {
            resetBotStats();
            openStatsModal();
        });
    }

    // Puzzle Banner inline controls
    const btnPuzzleHint = document.getElementById("btn-puzzle-hint");
    const btnPuzzleNext = document.getElementById("btn-puzzle-next");
    const btnPuzzleExit = document.getElementById("btn-puzzle-exit");
    if (btnPuzzleHint) btnPuzzleHint.addEventListener("click", () => controller.showPuzzleHint());
    if (btnPuzzleNext) btnPuzzleNext.addEventListener("click", () => controller.nextPuzzle());
    if (btnPuzzleExit) btnPuzzleExit.addEventListener("click", () => controller.exitPuzzleMode());
}
