import type { WebChessGame } from "./web_chess_game.js";
import { GameMode } from "./storage.js";
import { ChessClock } from "../core/chess_clock.js";
import { openFenPgnModal, openPuzzlesModal, openStatsModal, bindExtraModals } from "./modals_panel.js";

function openCustomTimeModal(): void {
    const modal = document.getElementById("modal-custom-time");
    if (!modal) return;
    modal.style.display = "flex";
    const input = document.getElementById("input-custom-minutes") as HTMLInputElement | null;
    if (input) {
        input.focus();
        input.select();
    }
}

export function bindDOMControls(controller: WebChessGame): void {
    const btnNew = document.getElementById("btn-new-game");
    if (btnNew) btnNew.addEventListener("click", () => controller.newGame());

    const btnUndo = document.getElementById("btn-undo");
    if (btnUndo) btnUndo.addEventListener("click", () => controller.undo());

    const btnRedo = document.getElementById("btn-redo");
    if (btnRedo) btnRedo.addEventListener("click", () => controller.redo());

    const btnHint = document.getElementById("btn-hint");
    if (btnHint) btnHint.addEventListener("click", () => controller.showHint());

    const btnAnalyze = document.getElementById("btn-analyze");
    if (btnAnalyze) btnAnalyze.addEventListener("click", () => controller.analyzePosition());

    const btnFen = document.getElementById("btn-fen");
    if (btnFen) btnFen.addEventListener("click", () => openFenPgnModal(controller));

    const btnPuzzles = document.getElementById("btn-puzzles");
    if (btnPuzzles) btnPuzzles.addEventListener("click", () => openPuzzlesModal(controller));

    const btnStats = document.getElementById("btn-stats");
    if (btnStats) btnStats.addEventListener("click", () => openStatsModal());

    const btnAutoFlip = document.getElementById("btn-autoflip");
    if (btnAutoFlip) {
        btnAutoFlip.classList.toggle("active-btn", controller.autoFlip);
        btnAutoFlip.addEventListener("click", () => {
            controller.autoFlip = !controller.autoFlip;
            btnAutoFlip.classList.toggle("active-btn", controller.autoFlip);
            if (controller.gameMode === "pass_and_play" && controller.autoFlip && !controller.dualBoardMode) {
                const shouldFlip = controller.game.getTurnPlayer() === "b";
                if (controller.boardElement.isFlipped !== shouldFlip) {
                    controller.boardElement.setFlipped(shouldFlip);
                    if (controller.secondBoardElement) controller.secondBoardElement.setFlipped(!shouldFlip);
                    controller.updatePlayerLabels();
                    controller.refresh();
                }
            }
        });
    }

    const btnFlip = document.getElementById("btn-flip-board");
    if (btnFlip) {
        btnFlip.addEventListener("click", () => {
            const nextFlipped = !controller.boardElement.isFlipped;
            controller.boardElement.setFlipped(nextFlipped);
            if (controller.secondBoardElement) controller.secondBoardElement.setFlipped(!nextFlipped);
            controller.updatePlayerLabels();
            controller.refresh();
        });
    }

    const btnDual = document.getElementById("btn-dual-board");
    if (btnDual) {
        btnDual.addEventListener("click", () => {
            controller.setDualBoardMode(!controller.dualBoardMode);
            controller.persistAutoSave();
        });
    }

    const btnTable = document.getElementById("btn-table-mode");
    if (btnTable) {
        btnTable.addEventListener("click", () => {
            const nextMode = !controller.boardElement.tableMode;
            controller.boardElement.setTableMode(nextMode);
            if (controller.secondBoardElement) controller.secondBoardElement.setTableMode(nextMode);
            btnTable.classList.toggle("active-btn", nextMode);
        });
    }

    const btnSound = document.getElementById("btn-sound");
    if (btnSound) {
        btnSound.addEventListener("click", () => {
            const muted = controller.soundManager.toggleMute();
            const label = document.getElementById("sound-label");
            if (label) label.innerText = muted ? "Muted" : "Sound";
            btnSound.classList.toggle("muted-btn", muted);
        });
    }

    const btnDraw = document.getElementById("btn-draw");
    if (btnDraw) btnDraw.addEventListener("click", () => controller.offerDraw());

    const btnDrawAccept = document.getElementById("btn-draw-accept");
    const btnDrawDecline = document.getElementById("btn-draw-decline");
    const modalDraw = document.getElementById("modal-draw-offer");

    if (btnDrawAccept) {
        btnDrawAccept.addEventListener("click", () => {
            if (modalDraw) modalDraw.style.display = "none";
            controller.acceptDraw();
        });
    }
    if (btnDrawDecline) {
        btnDrawDecline.addEventListener("click", () => {
            if (modalDraw) modalDraw.style.display = "none";
            controller.declineDraw();
        });
    }
    if (modalDraw) {
        modalDraw.addEventListener("click", (e) => {
            if (e.target === modalDraw && btnDrawDecline) btnDrawDecline.click();
        });
    }

    const btnResign = document.getElementById("btn-resign");
    if (btnResign) btnResign.addEventListener("click", () => controller.resignGame());

    const selectMode = document.getElementById("select-mode") as HTMLSelectElement | null;
    if (selectMode) {
        selectMode.addEventListener("change", () => {
            controller.exitPuzzleMode(true);
            controller.gameMode = selectMode.value as GameMode;
            if (controller.gameMode === "freeform") {
                controller.enterFreeformMode();
                return;
            }
            if (controller.gameMode === "lan_multiplayer") {
                controller.cancelPendingAI();
                controller.syncModePanels();
                controller.updateClockVisibility();
                controller.lanController.applyBoardOrientation();
                controller.refresh();
                controller.lanPanel.render();
                if (!controller.lanController.getPrimaryPeer()) {
                    controller.lanPanel.openModal();
                }
                return;
            }
            controller.syncModePanels();
            controller.updateClockVisibility();
            controller.newGame();
        });
    }

    controller.freeformEditor.bindControls();

    const selectDifficulty = document.getElementById("select-difficulty") as HTMLSelectElement | null;
    if (selectDifficulty) {
        selectDifficulty.addEventListener("change", () => {
            controller.aiDifficulty = selectDifficulty.value;
            controller.updatePlayerLabels();
        });
    }

    const selectBotWhite = document.getElementById("select-bot-white") as HTMLSelectElement | null;
    if (selectBotWhite) {
        selectBotWhite.addEventListener("change", () => {
            controller.whiteBotDifficulty = selectBotWhite.value;
            controller.updatePlayerLabels();
        });
    }

    const selectBotBlack = document.getElementById("select-bot-black") as HTMLSelectElement | null;
    if (selectBotBlack) {
        selectBotBlack.addEventListener("change", () => {
            controller.blackBotDifficulty = selectBotBlack.value;
            controller.updatePlayerLabels();
        });
    }

    const btnBvbToggle = document.getElementById("btn-bvb-toggle");
    if (btnBvbToggle) {
        btnBvbToggle.addEventListener("click", () => {
            controller.toggleBotVsBotPause();
        });
    }

    const selectTime = document.getElementById("select-time") as HTMLSelectElement | null;
    if (selectTime) {
        selectTime.addEventListener("change", () => {
            if (selectTime.value === "custom") {
                openCustomTimeModal();
            } else {
                const { seconds, increment } = ChessClock.parseControl(selectTime.value);
                controller.clock.setTime(seconds, increment);
                controller.newGame();
            }
        });
    }

    const selectTheme = document.getElementById("select-theme") as HTMLSelectElement | null;
    if (selectTheme) {
        selectTheme.addEventListener("change", () => controller.setTheme(selectTheme.value));
    }

    document.querySelectorAll(".theme-swatch").forEach((btn) => {
        btn.addEventListener("click", () => {
            const theme = btn.getAttribute("data-theme");
            if (theme) controller.setTheme(theme);
        });
    });

    const btnNavFirst = document.getElementById("btn-nav-first");
    const btnNavPrev = document.getElementById("btn-nav-prev");
    const btnNavNext = document.getElementById("btn-nav-next");
    const btnNavLast = document.getElementById("btn-nav-last");

    if (btnNavFirst) btnNavFirst.addEventListener("click", () => controller.scrubToPly(0));
    if (btnNavPrev) btnNavPrev.addEventListener("click", () => controller.scrubToPly(controller.getActivePly() - 1));
    if (btnNavNext) btnNavNext.addEventListener("click", () => controller.scrubToPly(controller.getActivePly() + 1));
    if (btnNavLast) btnNavLast.addEventListener("click", () => controller.scrubToPly(controller.getTotalPlies()));

    const statusBar = document.getElementById("status-bar");
    if (statusBar) {
        statusBar.addEventListener("click", () => {
            if (controller.isViewingHistory()) controller.scrubToPly(controller.getTotalPlies());
        });
    }

    window.addEventListener("keydown", (e: KeyboardEvent) => {
        const target = e.target as HTMLElement | null;
        const tag = target && target.tagName ? target.tagName.toLowerCase() : "";
        if (tag === "input" || tag === "select" || tag === "textarea") return;

        const anyOpenModal = ["modal-custom-time", "modal-draw-offer", "modal-fen-pgn", "modal-puzzles", "modal-stats", "modal-lan-bridge"]
            .some(id => document.getElementById(id)?.style.display === "flex");
        if (anyOpenModal) return;

        if (controller.getTotalPlies() === 0) return;

        if (e.key === "ArrowLeft") {
            e.preventDefault();
            controller.scrubToPly(controller.getActivePly() - 1);
        } else if (e.key === "ArrowRight") {
            e.preventDefault();
            controller.scrubToPly(controller.getActivePly() + 1);
        } else if (e.key === "Home") {
            e.preventDefault();
            controller.scrubToPly(0);
        } else if (e.key === "End") {
            e.preventDefault();
            controller.scrubToPly(controller.getTotalPlies());
        }
    });

    // Custom time modal controls (minutes + Fisher increment)
    const modal = document.getElementById("modal-custom-time");
    const btnCustomSet = document.getElementById("btn-custom-set");
    const btnCustomCancel = document.getElementById("btn-custom-cancel");
    const inputCustomMins = document.getElementById("input-custom-minutes") as HTMLInputElement | null;
    const inputCustomInc = document.getElementById("input-custom-increment") as HTMLInputElement | null;

    if (btnCustomSet) {
        btnCustomSet.addEventListener("click", () => {
            const mins = inputCustomMins ? parseInt(inputCustomMins.value, 10) : 10;
            const inc = inputCustomInc ? parseInt(inputCustomInc.value, 10) : 0;
            const validMins = Math.max(1, Math.min(180, isNaN(mins) ? 10 : mins));
            const validInc = Math.max(0, Math.min(60, isNaN(inc) ? 0 : inc));

            if (selectTime) {
                const customOption = selectTime.querySelector("option[value='custom']");
                if (customOption) customOption.textContent = validInc > 0 ? `Custom (${validMins}+${validInc})` : `Custom (${validMins} min)`;
            }

            controller.clock.setTime(validMins * 60, validInc);
            if (modal) modal.style.display = "none";
            controller.newGame();
        });
    }

    if (btnCustomCancel) {
        btnCustomCancel.addEventListener("click", () => {
            if (modal) modal.style.display = "none";
            if (selectTime) {
                const cur = `${controller.clock.initialTime}+${controller.clock.incrementSeconds}`;
                const matching = Array.from(selectTime.options).find(o => o.value === cur || o.value === String(controller.clock.initialTime));
                selectTime.value = matching ? matching.value : "custom";
            }
        });
    }

    if (modal) {
        modal.addEventListener("click", (e) => {
            if (e.target === modal && btnCustomCancel) btnCustomCancel.click();
        });
    }

    const btnCopyPgn = document.getElementById("btn-copy-pgn");
    if (btnCopyPgn) btnCopyPgn.addEventListener("click", () => controller.copyPGN());

    bindExtraModals(controller);
    controller.updateUndoRedoButtons();
}
