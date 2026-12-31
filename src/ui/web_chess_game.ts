import { ChessGame, GameSnapshot } from "../core/chess_game.js";
import { BoardPosition } from "../core/board_position.js";
import { Piece } from "../core/piece.js";
import { ChessClock } from "../core/chess_clock.js";
import { AIPlayer } from "../ai/ai_player.js";
import { BoardElement } from "./board_element.js";
import { EndCard } from "./end_card.js";
import { PromotionCard } from "./promotion_card.js";
import { SoundManager } from "./sound_effects.js";
import {
    GameMode,
    MoveQuality,
    MoveQualityRecord,
    loadSavedTheme,
    saveTheme,
    loadAutoSave,
    saveAutoSave,
    clearAutoSave,
    recordBotResult
} from "./storage.js";
import { PuzzleController } from "./puzzle_mode.js";
import {
    renderClockDisplay,
    renderClockVisibility,
    renderModePanels,
    renderEvaluationBar,
    renderOpeningBanner,
    renderPlayerLabels,
    renderCapturedAndMaterial,
    renderNotationList,
    renderUndoRedoButtons,
    renderStatusBar,
    copyMoveHistoryAsPGN
} from "./hud_renderer.js";
import { FreeformEditor, EditorTool } from "./freeform_editor.js";
import { bindDOMControls } from "./dom_controls.js";
import { LanController } from "./lan_controller.js";
import { LanPanelUI } from "./lan_panel.js";

export { MoveQuality, MoveQualityRecord };

export class WebChessGame {
    public boardContainer: HTMLElement;
    public secondaryBoardContainer: HTMLElement | null = null;
    public game: ChessGame;
    public boardElement: BoardElement;
    public secondBoardElement: BoardElement | null = null;
    public soundManager: SoundManager;
    public clock: ChessClock;
    public freeformEditor: FreeformEditor;

    public gameMode: GameMode = "pass_and_play";
    public aiDifficulty = "bot_1600";
    public whiteBotDifficulty = "bot_2200";
    public blackBotDifficulty = "bot_3150";
    public botVsBotPaused = false;
    public autoFlip = false;
    public dualBoardMode = false;
    public aiThinking = false;
    public resultRecorded = false;
    public engineEvalOverride: { scoreCp: number | null; mateIn: number | null } | null = null;

    public undoStack: GameSnapshot[] = [];
    public redoStack: GameSnapshot[] = [];

    public lastEvalScore = 0;
    public moveQualities: MoveQualityRecord[] = [];

    public currentTheme = "wood";
    public viewingPly: number | null = null;
    public endCardDismissed = false;
    public aiTimeoutId: ReturnType<typeof setTimeout> | null = null;
    public aiGenerationId = 0;
    public pendingPromotionPrevEval: number | undefined = undefined;
    public themeAnimTimeout: ReturnType<typeof setTimeout> | null = null;
    public puzzleController: PuzzleController;
    public lanController: LanController;
    public lanPanel: LanPanelUI;

    constructor(boardContainer: HTMLElement) {
        this.boardContainer = boardContainer;
        this.soundManager = new SoundManager();
        this.clock = new ChessClock(600);
        this.game = new ChessGame();
        this.freeformEditor = new FreeformEditor(this);
        this.puzzleController = new PuzzleController(this);
        this.lanController = new LanController(this);

        this.boardElement = new BoardElement(this, this.boardContainer, this.game);
        this.secondaryBoardContainer = document.getElementById("board-container-secondary");
        this.secondBoardElement = this.secondaryBoardContainer
            ? new BoardElement(this, this.secondaryBoardContainer, this.game)
            : null;
        if (this.secondBoardElement) {
            this.secondBoardElement.setFlipped(true);
        }

        this.setTheme(loadSavedTheme(), false);
        this.setupClockHandlers();
        bindDOMControls(this);
        this.lanPanel = new LanPanelUI(this);

        if (!this.tryRestoreAutoSavedGame()) {
            this.refresh();
        }
    }

    // Backwards-compatible accessors for BoardElement
    public get editorTool(): EditorTool {
        return this.freeformEditor.tool;
    }
    public get editorPalettePiece(): { name: string; colour: string } | null {
        return this.freeformEditor.palettePiece;
    }
    public get editorSelectedSquare(): BoardPosition | null {
        return this.freeformEditor.selectedSquare;
    }
    public set editorSelectedSquare(pos: BoardPosition | null) {
        this.freeformEditor.selectedSquare = pos;
    }

    public setTheme(theme: string, animate = true): void {
        this.currentTheme = theme;
        saveTheme(theme);
        document.body.setAttribute("data-theme", theme);

        if (animate) {
            if (this.themeAnimTimeout) clearTimeout(this.themeAnimTimeout);
            this.boardContainer.classList.add("theme-transitioning");
            this.secondaryBoardContainer?.classList.add("theme-transitioning");
            this.themeAnimTimeout = setTimeout(() => {
                this.boardContainer.classList.remove("theme-transitioning");
                this.secondaryBoardContainer?.classList.remove("theme-transitioning");
            }, 680);
        }

        this.boardContainer.setAttribute("data-theme", theme);
        this.secondaryBoardContainer?.setAttribute("data-theme", theme);

        const selectTheme = document.getElementById("select-theme") as HTMLSelectElement | null;
        if (selectTheme) selectTheme.value = theme;

        document.querySelectorAll(".theme-swatch").forEach((btn) => {
            btn.classList.toggle("active", btn.getAttribute("data-theme") === theme);
        });
    }

    public setDualBoardMode(enabled: boolean): void {
        this.dualBoardMode = Boolean(enabled);
        document.querySelector(".app-container")?.classList.toggle("dual-board-active", this.dualBoardMode);
        document.getElementById("btn-dual-board")?.classList.toggle("active-btn", this.dualBoardMode);

        const secondaryCol = document.getElementById("secondary-board-column");
        if (secondaryCol) secondaryCol.style.display = this.dualBoardMode ? "flex" : "none";

        const primaryBadge = document.getElementById("pov-badge-primary");
        if (primaryBadge) primaryBadge.style.display = this.dualBoardMode ? "flex" : "none";

        if (this.dualBoardMode) {
            this.boardElement.setFlipped(false);
            this.secondBoardElement?.setFlipped(true);
        }
        this.refresh();
    }

    private tryRestoreAutoSavedGame(): boolean {
        const payload = loadAutoSave();
        if (!payload) return false;

        const snapshot = payload.snapshot || (payload as unknown as GameSnapshot);
        if (!snapshot?.board || !snapshot.moveHistory?.length || snapshot.state !== "ongoing") {
            return false;
        }

        this.game.restoreSnapshot(snapshot);

        if (payload.gameMode) {
            this.gameMode = payload.gameMode;
            const selectMode = document.getElementById("select-mode") as HTMLSelectElement | null;
            if (selectMode) selectMode.value = this.gameMode;
            const rowDifficulty = document.getElementById("row-difficulty");
            if (rowDifficulty) rowDifficulty.style.display = this.gameMode.startsWith("vs_bot") ? "flex" : "none";
        }

        if (payload.aiDifficulty) {
            this.aiDifficulty = payload.aiDifficulty;
            const selectDiff = document.getElementById("select-difficulty") as HTMLSelectElement | null;
            if (selectDiff) selectDiff.value = this.aiDifficulty;
        }

        if (payload.whiteBotDifficulty) {
            this.whiteBotDifficulty = payload.whiteBotDifficulty;
            const sw = document.getElementById("select-bot-white") as HTMLSelectElement | null;
            if (sw) sw.value = this.whiteBotDifficulty;
        }
        if (payload.blackBotDifficulty) {
            this.blackBotDifficulty = payload.blackBotDifficulty;
            const sb = document.getElementById("select-bot-black") as HTMLSelectElement | null;
            if (sb) sb.value = this.blackBotDifficulty;
        }

        if (payload.initialSeconds !== undefined) {
            const inc = payload.incrementSeconds ?? 0;
            this.clock.setTime(payload.initialSeconds, inc);
            const selectTime = document.getElementById("select-time") as HTMLSelectElement | null;
            if (selectTime) {
                const key = inc > 0 ? `${payload.initialSeconds}+${inc}` : payload.initialSeconds.toString();
                const matching = Array.from(selectTime.options).find(o => o.value === key);
                selectTime.value = matching ? matching.value : "custom";
            }
        }

        if (snapshot.whiteTime !== undefined && snapshot.blackTime !== undefined) {
            this.clock.whiteTime = snapshot.whiteTime;
            this.clock.blackTime = snapshot.blackTime;
        }

        if (Array.isArray(payload.undoStack)) this.undoStack = payload.undoStack;
        if (Array.isArray(payload.redoStack)) this.redoStack = payload.redoStack;
        if (Array.isArray(payload.moveQualities)) this.moveQualities = payload.moveQualities;

        if (typeof payload.autoFlip === "boolean") {
            this.autoFlip = payload.autoFlip;
            document.getElementById("btn-autoflip")?.classList.toggle("active-btn", this.autoFlip);
        }
        if (typeof payload.tableMode === "boolean") {
            this.boardElement.setTableMode(payload.tableMode);
            this.secondBoardElement?.setTableMode(payload.tableMode);
            document.getElementById("btn-table-mode")?.classList.toggle("active-btn", payload.tableMode);
        }
        if (typeof payload.isFlipped === "boolean") {
            this.boardElement.setFlipped(payload.isFlipped);
            this.secondBoardElement?.setFlipped(!payload.isFlipped);
        }
        if (typeof payload.dualBoardMode === "boolean") {
            this.setDualBoardMode(payload.dualBoardMode);
        }

        this.viewingPly = null;
        this.endCardDismissed = false;
        this.updateClockVisibility();
        this.updateUndoRedoButtons();
        this.refresh();

        if (this.isAITurn()) {
            this.triggerAIMove();
        }
        return true;
    }

    public persistAutoSave(): void {
        if (this.game.state === "ongoing" && this.game.moveHistory.length > 0) {
            const snapshot = this.game.createSnapshot(this.clock.whiteTime, this.clock.blackTime, this.lastEvalScore);
            saveAutoSave({
                snapshot,
                undoStack: this.undoStack,
                redoStack: this.redoStack,
                moveQualities: this.moveQualities,
                gameMode: this.gameMode,
                aiDifficulty: this.aiDifficulty,
                whiteBotDifficulty: this.whiteBotDifficulty,
                blackBotDifficulty: this.blackBotDifficulty,
                initialSeconds: this.clock.initialTime,
                incrementSeconds: this.clock.incrementSeconds,
                isFlipped: this.boardElement.isFlipped,
                tableMode: this.boardElement.tableMode,
                autoFlip: this.autoFlip,
                dualBoardMode: this.dualBoardMode
            });
        } else {
            clearAutoSave();
        }
    }

    private setupClockHandlers(): void {
        this.clock.onTick = (whiteTime, blackTime, activePlayer) => {
            renderClockDisplay(whiteTime, blackTime, activePlayer, this.boardElement.isFlipped, this.clock.isRunning);
        };
        this.clock.onTimeOut = () => {
            this.game.state = "timeout";
            this.soundManager.playGameEnd();
            this.maybeRecordBotGameResult();
            this.showEndCard();
            this.persistAutoSave();
        };
        this.clock.onLowTime = () => {
            this.soundManager.playLowTime();
        };
    }

    public syncModePanels(): void {
        renderModePanels(this.gameMode);
    }

    public updateClockVisibility(): void {
        renderClockVisibility(this.gameMode, this.clock.initialTime);
    }

    public getActiveBotKey(): string {
        if (this.gameMode === "bot_vs_bot") {
            return this.game.getTurnPlayer() === "w" ? this.whiteBotDifficulty : this.blackBotDifficulty;
        }
        return this.aiDifficulty;
    }

    public toggleBotVsBotPause(): void {
        this.botVsBotPaused = !this.botVsBotPaused;
        const btn = document.getElementById("btn-bvb-toggle");
        if (btn) btn.textContent = this.botVsBotPaused ? "Resume" : "Pause";
        if (this.botVsBotPaused) {
            this.cancelPendingAI();
        } else if (this.gameMode === "bot_vs_bot" && this.game.state === "ongoing") {
            this.triggerAIMove();
        }
        this.updateStatusBar();
    }

    public startPuzzle(index: number): void {
        this.puzzleController.start(index);
    }
    public nextPuzzle(): void {
        this.puzzleController.next();
    }
    public showPuzzleHint(): void {
        this.puzzleController.showHint();
    }
    public exitPuzzleMode(silent = false): void {
        this.puzzleController.exit(silent);
    }

    public loadCustomFEN(fen: string): boolean {
        try {
            const parts = fen.trim().split(/\s+/);
            if (parts.length < 1) return false;
            const rows = parts[0].split("/");
            if (rows.length !== 8) return false;
            const temp = new ChessGame();
            temp.loadFEN(fen);
            let wk = 0, bk = 0;
            for (let i = 0; i < 8; i++) {
                for (let j = 0; j < 8; j++) {
                    const p = temp.boardState[i][j];
                    if (p.name === "king") {
                        if (p.colour === "w") wk++;
                        else bk++;
                    }
                }
            }
            if (wk !== 1 || bk !== 1) return false;

            this.cancelPendingAI();
            this.exitPuzzleMode(true);
            this.game = temp;
            this.boardElement.game = this.game;
            if (this.secondBoardElement) this.secondBoardElement.game = this.game;
            this.undoStack = [];
            this.redoStack = [];
            this.moveQualities = [];
            this.viewingPly = null;
            this.endCardDismissed = false;
            this.resultRecorded = false;
            this.engineEvalOverride = null;
            this.boardElement.rebuildBoard();
            this.secondBoardElement?.rebuildBoard();
            this.soundManager.playMove();
            this.refresh();
            if (this.isAITurn()) this.triggerAIMove();
            return true;
        } catch {
            return false;
        }
    }

    public enterFreeformMode(): void {
        this.freeformEditor.enterMode();
    }

    public handleEditorSelection(position: BoardPosition): void {
        this.freeformEditor.handleSelection(position);
    }

    public handleEditorDragDrop(fromPos: BoardPosition, toPos: BoardPosition): void {
        this.freeformEditor.handleDragDrop(fromPos, toPos);
    }

    public handleEditorErase(pos: BoardPosition): void {
        this.freeformEditor.handleErase(pos);
    }

    public placeEditorPiece(position: BoardPosition, name: string, colour: string): void {
        this.freeformEditor.placePiece(position, name, colour);
    }

    public setEditorTool(tool: EditorTool, palettePiece: { name: string; colour: string } | null = null): void {
        this.freeformEditor.setTool(tool, palettePiece);
    }

    public isAITurn(): boolean {
        if (this.gameMode === "freeform" || this.gameMode === "lan_multiplayer" || this.puzzleController.activePuzzle) return false;
        if (this.game.state !== "ongoing" || this.aiThinking) return true;
        if (this.gameMode === "bot_vs_bot") return !this.botVsBotPaused;
        const turn = this.game.getTurnPlayer();
        return (this.gameMode === "vs_bot_white" && turn === "b") ||
               (this.gameMode === "vs_bot_black" && turn === "w");
    }

    public cancelPendingAI(): void {
        if (this.aiTimeoutId) {
            clearTimeout(this.aiTimeoutId);
            this.aiTimeoutId = null;
        }
        this.aiGenerationId += 1;
        this.aiThinking = false;
    }

    public newGame(): void {
        if (this.gameMode === "lan_multiplayer" && !this.lanController.isApplyingRemote) {
            if (this.lanController.getPrimaryPeer()) {
                this.lanController.startNewLanMatch(this.lanController.getLocalSeat() === "b" ? "b" : "w");
                return;
            }
            this.lanPanel.openModal();
            return;
        }
        this.cancelPendingAI();
        this.game = new ChessGame();
        this.boardElement.game = this.game;
        if (this.secondBoardElement) this.secondBoardElement.game = this.game;

        this.undoStack = [];
        this.redoStack = [];
        this.moveQualities = [];
        this.lastEvalScore = 0;
        this.engineEvalOverride = null;
        this.resultRecorded = false;
        this.botVsBotPaused = false;
        this.viewingPly = null;
        this.endCardDismissed = false;
        this.freeformEditor.selectedSquare = null;
        const bvbBtn = document.getElementById("btn-bvb-toggle");
        if (bvbBtn) bvbBtn.textContent = "Pause";
        clearAutoSave();

        this.syncModePanels();
        this.updateClockVisibility();

        if (this.gameMode === "freeform") {
            this.enterFreeformMode();
            return;
        }

        if (this.gameMode === "bot_vs_bot") {
            this.clock.pause();
            this.clock.setTime(0, 0);
        } else {
            const selectTime = document.getElementById("select-time") as HTMLSelectElement | null;
            if (selectTime && selectTime.value !== "custom") {
                const parts = selectTime.value.split("+");
                const sec = parseInt(parts[0], 10) || 0;
                const inc = parseInt(parts[1] || "0", 10) || 0;
                this.clock.setTime(sec, inc);
            } else if (this.clock.initialTime > 0) {
                this.clock.setTime(this.clock.initialTime, this.clock.incrementSeconds);
            }
        }
        this.updateClockVisibility();

        this.boardElement.isFlipped = !this.dualBoardMode && this.gameMode === "vs_bot_black";
        this.boardElement.rebuildBoard();
        if (this.secondBoardElement) {
            this.secondBoardElement.isFlipped = !this.boardElement.isFlipped;
            this.secondBoardElement.rebuildBoard();
        }
        this.updatePlayerLabels();
        this.updateUndoRedoButtons();
        this.refresh();

        if (this.gameMode === "vs_bot_black" || this.gameMode === "bot_vs_bot") {
            this.triggerAIMove();
        }
    }

    public pushUndoSnapshot(): void {
        const snapshot = this.game.createSnapshot(this.clock.whiteTime, this.clock.blackTime, this.lastEvalScore);
        this.undoStack.push(snapshot);
        if (this.undoStack.length > 500) this.undoStack.shift();
        this.redoStack = [];
        this.viewingPly = null;
        this.updateUndoRedoButtons();
    }

    public isViewingHistory(): boolean {
        return this.viewingPly !== null;
    }

    public getTotalPlies(): number {
        return this.game.moveHistory.length;
    }

    public getActivePly(): number {
        return this.viewingPly !== null ? this.viewingPly : this.getTotalPlies();
    }

    public getPreviewSnapshot(): GameSnapshot | null {
        if (this.viewingPly === null) return null;
        return this.undoStack[this.viewingPly] || null;
    }

    public scrubToPly(targetPly: number): void {
        const total = this.getTotalPlies();
        if (total === 0) return;

        const clamped = Math.max(0, Math.min(total, targetPly));
        if (clamped === this.getActivePly()) return;

        this.viewingPly = clamped >= total ? null : clamped;
        if (this.isGameOver()) this.endCardDismissed = true;
        this.soundManager.playMove();
        this.refresh();
    }

    public undo(): void {
        if (this.undoStack.length === 0) return;
        if (this.gameMode === "lan_multiplayer" && !this.lanController.isApplyingRemote) {
            this.lanController.sendUndoRequest();
            return;
        }
        this.cancelPendingAI();
        this.viewingPly = null;
        this.endCardDismissed = false;

        this.redoStack.push(this.game.createSnapshot(this.clock.whiteTime, this.clock.blackTime, this.lastEvalScore));

        let targetSnapshot = this.undoStack.pop()!;
        if (this.gameMode.startsWith("vs_bot") && this.undoStack.length > 0 && !this.isAITurn()) {
            this.redoStack.push(targetSnapshot);
            targetSnapshot = this.undoStack.pop()!;
        }

        this.restoreFromSnapshot(targetSnapshot);
        this.moveQualities = this.moveQualities.slice(0, this.game.moveHistory.length);
        this.updateUndoRedoButtons();
        this.refresh();
        this.persistAutoSave();
    }

    public redo(): void {
        if (this.redoStack.length === 0) return;
        this.cancelPendingAI();
        this.viewingPly = null;
        this.endCardDismissed = false;

        this.undoStack.push(this.game.createSnapshot(this.clock.whiteTime, this.clock.blackTime, this.lastEvalScore));

        let targetSnapshot = this.redoStack.pop()!;
        if (this.gameMode.startsWith("vs_bot") && this.redoStack.length > 0) {
            this.undoStack.push(targetSnapshot);
            targetSnapshot = this.redoStack.pop()!;
        }

        this.restoreFromSnapshot(targetSnapshot);
        this.updateUndoRedoButtons();
        this.refresh();
        this.persistAutoSave();
    }

    private restoreFromSnapshot(snapshot: GameSnapshot): void {
        this.game.restoreSnapshot(snapshot);
        if (snapshot.whiteTime !== undefined && snapshot.blackTime !== undefined) {
            this.clock.whiteTime = snapshot.whiteTime;
            this.clock.blackTime = snapshot.blackTime;
        }
        if (this.gameMode === "pass_and_play" && this.autoFlip && !this.dualBoardMode) {
            this.boardElement.setFlipped(this.game.getTurnPlayer() === "b");
        }
    }

    public updateUndoRedoButtons(): void {
        renderUndoRedoButtons(
            this.undoStack.length > 0,
            this.redoStack.length > 0,
            this.getActivePly(),
            this.getTotalPlies()
        );
    }

    public async showHint(): Promise<void> {
        if (this.game.state !== "ongoing" || this.aiThinking) return;
        if (this.puzzleController.activePuzzle) {
            this.puzzleController.showHint();
            return;
        }

        const statusEl = document.getElementById("status-bar");
        if (statusEl) {
            statusEl.innerText = "Finding best move...";
            statusEl.className = "status-bar thinking";
        }
        const bestMove = await AIPlayer.findBestMoveAsync(this.game, this.game.getTurnPlayer(), "bot_3000", true);
        if (!bestMove) return;

        this.boardElement.showHint(bestMove.piece, bestMove.destination);
        if (this.secondBoardElement && this.dualBoardMode) {
            this.secondBoardElement.showHint(bestMove.piece, bestMove.destination);
        }
        if (statusEl) {
            const fromSq = `${String.fromCharCode(97 + bestMove.piece.j)}${8 - bestMove.piece.i}`;
            const toSq = `${String.fromCharCode(97 + bestMove.destination.j)}${8 - bestMove.destination.i}`;
            statusEl.innerText = `Best move: ${bestMove.piece.name.toUpperCase()} from ${fromSq} to ${toSq}`;
            statusEl.className = "status-bar";
        }
    }

    public async analyzePosition(): Promise<void> {
        if (this.game.state !== "ongoing" || this.aiThinking) return;
        const statusEl = document.getElementById("status-bar");
        if (statusEl) {
            statusEl.innerText = "Stockfish analyzing position...";
            statusEl.className = "status-bar thinking";
        }
        const result = await AIPlayer.analyzePosition(this.game, 2000);
        if (!result) return;

        this.engineEvalOverride = { scoreCp: result.scoreCp, mateIn: result.mateIn };
        renderEvaluationBar(this.game, this.getPreviewSnapshot(), this.engineEvalOverride);

        if (result.move) {
            this.boardElement.showHint(result.move.piece, result.move.destination);
            if (this.secondBoardElement && this.dualBoardMode) {
                this.secondBoardElement.showHint(result.move.piece, result.move.destination);
            }
        }
        if (statusEl) {
            const evalText = result.mateIn !== null
                ? (result.mateIn > 0 ? `+M${Math.abs(result.mateIn)}` : `-M${Math.abs(result.mateIn)}`)
                : (result.scoreCp !== null ? `${result.scoreCp >= 0 ? "+" : ""}${(result.scoreCp / 100).toFixed(2)}` : "0.00");
            const pvText = result.pv.length > 0 ? ` · PV: ${result.pv.slice(0, 4).join(" ")}` : "";
            statusEl.innerText = `Eval ${evalText} (d${result.depth})${pvText}`;
            statusEl.className = "status-bar";
        }
    }

    public isGameOver(): boolean {
        return [
            "checkmate", "stalemate", "timeout", "resigned",
            "draw_insufficient", "draw_repetition", "draw_fivefold",
            "draw_50move", "draw_75move", "draw_agreement"
        ].includes(this.game.state);
    }

    public offerDraw(): void {
        if (this.game.state !== "ongoing" || this.aiThinking) return;

        if (this.gameMode === "lan_multiplayer") {
            this.lanController.sendDrawOffer();
            return;
        }

        if (this.gameMode === "pass_and_play") {
            const currentTurn = this.game.getTurnPlayer();
            const offeringPlayer = currentTurn === "w" ? "White" : "Black";
            const otherPlayer = currentTurn === "w" ? "Black" : "White";
            const textEl = document.getElementById("draw-offer-text");
            if (textEl) textEl.innerText = `${offeringPlayer} offers a draw. Does ${otherPlayer} accept?`;
            const modal = document.getElementById("modal-draw-offer");
            if (modal) modal.style.display = "flex";
            return;
        }

        const evalScore = AIPlayer.evaluateBoard(this.game.boardState);
        const botColour = this.gameMode === "vs_bot_white" ? "b" : "w";
        const botAdvantage = botColour === "w" ? evalScore : -evalScore;

        if (botAdvantage <= 80) {
            this.acceptDraw();
        } else {
            const statusEl = document.getElementById("status-bar");
            if (statusEl) {
                statusEl.innerText = "Computer declines the draw offer! Game continues.";
                statusEl.className = "status-bar check";
                setTimeout(() => this.updateStatusBar(), 2500);
            }
        }
    }

    public acceptDraw(): void {
        if (this.gameMode === "lan_multiplayer" && !this.lanController.isApplyingRemote) {
            this.lanController.sendDrawResponse(true);
        }
        this.game.state = "draw_agreement";
        this.clock.pause();
        this.soundManager.playGameEnd();
        this.maybeRecordBotGameResult();
        this.refresh();
        this.showEndCard();
        this.persistAutoSave();
    }

    public declineDraw(): void {
        if (this.gameMode === "lan_multiplayer" && !this.lanController.isApplyingRemote) {
            this.lanController.sendDrawResponse(false);
        }
        const statusEl = document.getElementById("status-bar");
        if (statusEl) {
            statusEl.innerText = "Draw offer declined. Game continues!";
            statusEl.className = "status-bar";
            setTimeout(() => this.updateStatusBar(), 2000);
        }
    }

    public resignGame(): void {
        if (this.game.state !== "ongoing") return;
        if (this.gameMode === "lan_multiplayer" && !this.lanController.isApplyingRemote) {
            this.lanController.sendResign();
        }

        const turn = this.game.getTurnPlayer();
        const winner = turn === "w" ? "Black" : "White";
        this.game.state = "resigned";
        this.clock.pause();
        this.soundManager.playGameEnd();

        const statusEl = document.getElementById("status-bar");
        if (statusEl) {
            statusEl.innerText = `${turn === "w" ? "White" : "Black"} resigned. ${winner} wins!`;
            statusEl.className = "status-bar checkmate";
        }

        this.maybeRecordBotGameResult();
        this.showEndCard();
        this.persistAutoSave();
    }

    public processSelection(position: BoardPosition): void {
        if (this.gameMode === "freeform") {
            this.handleEditorSelection(position);
            return;
        }
        if (this.gameMode === "lan_multiplayer" && !this.lanController.isLocalTurn()) {
            return;
        }
        if (this.isAITurn() || this.game.state === "promotion") return;
        if (this.isViewingHistory()) {
            this.scrubToPly(this.getTotalPlies());
            return;
        }

        const moveCountBefore = this.game.moveHistory.length;
        const prevEval = AIPlayer.evaluateBoard(this.game.boardState);

        if (this.game.moveTracker.active) {
            const activePiece = this.game.moveTracker.activePiece;
            if (activePiece.possibleMoves.some(m => m.i === position.i && m.j === position.j)) {
                this.pushUndoSnapshot();
            }
        }

        const piece: Piece = this.game.submitSelection(position);
        const moveMade = this.game.moveHistory.length > moveCountBefore;

        if (moveMade) {
            this.endCardDismissed = false;
            this.engineEvalOverride = null;
            if (this.game.state === "promotion") {
                this.pendingPromotionPrevEval = prevEval;
                this.clock.pause();
                this.refresh();
                return;
            }
            if (this.puzzleController.activePuzzle) {
                const lm = this.game.lastMoves[0];
                const uci = lm
                    ? `${String.fromCharCode(97 + lm.from.j)}${8 - lm.from.i}${String.fromCharCode(97 + lm.to.j)}${8 - lm.to.i}`
                    : "";
                this.playMoveSound();
                this.puzzleController.handlePlayedMove(uci);
                return;
            }
            this.afterCompletedMove(prevEval, false);
            if (this.gameMode === "lan_multiplayer") {
                const lm = this.game.lastMoves[0];
                if (lm) {
                    this.lanController.broadcastLocalMove(lm.from, lm.to);
                }
            }
        }

        this.refresh();

        if (this.game.moveTracker.active) {
            this.boardElement.highlightActivePiece(piece);
            if (this.secondBoardElement && this.dualBoardMode) {
                this.secondBoardElement.highlightActivePiece(piece);
            }
        }

        if (moveMade) this.triggerAIMove();
    }

    private afterCompletedMove(prevEval: number, skipSound: boolean): void {
        this.evaluateLatestMoveQuality(prevEval);
        if (this.gameMode !== "bot_vs_bot" && this.game.state === "ongoing" && this.clock.initialTime > 0) {
            const hadStarted = this.clock.isRunning;
            this.clock.start();
            this.clock.switchTurn(this.game.getTurnPlayer(), hadStarted);
        }
        if (!skipSound) this.playMoveSound();
        this.maybeRecordBotGameResult();

        if (this.gameMode === "pass_and_play" && this.autoFlip && !this.dualBoardMode && this.game.state === "ongoing") {
            const shouldFlip = this.game.getTurnPlayer() === "b";
            if (this.boardElement.isFlipped !== shouldFlip) {
                this.boardElement.setFlipped(shouldFlip);
            }
        }
        this.persistAutoSave();
    }

    private evaluateLatestMoveQuality(evalBefore: number): void {
        const evalAfter = AIPlayer.evaluateBoard(this.game.boardState);
        const lastMoveStr = this.game.moveHistory[this.game.moveHistory.length - 1];
        const turnWhoMoved = this.game.turncount % 2 === 1 ? "w" : "b";
        const delta = turnWhoMoved === "w" ? evalBefore - evalAfter : evalAfter - evalBefore;

        let quality: MoveQuality = "best";
        if (delta <= 25) quality = "best";
        else if (delta <= 80) quality = "good";
        else if (delta <= 180) quality = "inaccuracy";
        else if (delta <= 350) quality = "mistake";
        else quality = "blunder";

        this.moveQualities.push({ move: lastMoveStr, quality });
        this.lastEvalScore = evalAfter;
    }

    private playMoveSound(): void {
        if (this.isGameOver()) {
            this.soundManager.playGameEnd();
            return;
        }
        const latestMove = this.game.lastMoves?.[0] ?? null;
        const king = this.game.getKingOfColour(this.game.getTurnPlayer());

        if (king.threatened) this.soundManager.playCheck();
        else if (latestMove && latestMove.piece.name === "king" && Math.abs(latestMove.from.j - latestMove.to.j) === 2) {
            this.soundManager.playCastle();
        } else if (latestMove?.captured) this.soundManager.playCapture();
        else this.soundManager.playMove();
    }

    private maybeRecordBotGameResult(): void {
        if (this.resultRecorded || !this.isGameOver()) return;
        if (!this.gameMode.startsWith("vs_bot")) return;
        this.resultRecorded = true;
        const playerColour = this.gameMode === "vs_bot_white" ? "w" : "b";
        if (this.game.state === "checkmate" || this.game.state === "timeout" || this.game.state === "resigned") {
            const loser = this.game.getTurnPlayer();
            recordBotResult(this.aiDifficulty, loser === playerColour ? "loss" : "win");
        } else {
            recordBotResult(this.aiDifficulty, "draw");
        }
    }

    public triggerAIMove(): void {
        if (this.game.state !== "ongoing" || !this.isAITurn()) return;

        this.aiThinking = true;
        this.updateStatusBar();

        const botKey = this.getActiveBotKey();
        const profile = AIPlayer.getProfile(botKey);
        const minD = this.gameMode === "bot_vs_bot" ? 350 : (profile.minDelay || 600);
        const maxD = this.gameMode === "bot_vs_bot" ? 700 : (profile.maxDelay || 1100);
        const delay = Math.floor(Math.random() * (maxD - minD + 1)) + minD;
        const genId = this.aiGenerationId;

        this.aiTimeoutId = setTimeout(() => {
            this.aiTimeoutId = null;
            this.executeAIMove(genId, botKey);
        }, delay);
    }

    private async executeAIMove(genId: number, botKey: string): Promise<void> {
        if (this.game.state !== "ongoing" || genId !== this.aiGenerationId) {
            this.aiThinking = false;
            return;
        }

        const prevEval = AIPlayer.evaluateBoard(this.game.boardState);
        const bestMove = await AIPlayer.findBestMoveAsync(this.game, this.game.getTurnPlayer(), botKey);

        if (this.game.state !== "ongoing" || genId !== this.aiGenerationId) {
            this.aiThinking = false;
            return;
        }

        if (bestMove) {
            this.pushUndoSnapshot();
            this.endCardDismissed = false;
            this.engineEvalOverride = null;
            this.game.makeMove(bestMove.piece, bestMove.destination);

            if ((this.game.state as string) === "promotion") {
                const promoMap: Record<string, string> = { q: "Queen", r: "Rook", b: "Bishop", n: "Knight" };
                const promoChar = bestMove.uci && bestMove.uci.length === 5 ? bestMove.uci[4] : "q";
                this.game.submitPromotionChoice(promoMap[promoChar] || "Queen");
                this.soundManager.playPromote();
            }

            this.afterCompletedMove(prevEval, false);
        }

        this.aiThinking = false;
        this.refresh();

        if (this.gameMode === "bot_vs_bot" && !this.botVsBotPaused && this.game.state === "ongoing") {
            this.triggerAIMove();
        }
    }

    public onPromotionChoiceSubmitted(): void {
        const prevEval = this.pendingPromotionPrevEval ?? this.lastEvalScore;
        this.pendingPromotionPrevEval = undefined;
        this.soundManager.playPromote();
        if (this.puzzleController.activePuzzle) {
            const lm = this.game.lastMoves[0];
            const promoChar = lm?.piece?.name ? lm.piece.name === "knight" ? "n" : lm.piece.name[0] : "q";
            const uci = lm
                ? `${String.fromCharCode(97 + lm.from.j)}${8 - lm.from.i}${String.fromCharCode(97 + lm.to.j)}${8 - lm.to.i}${promoChar}`
                : "";
            this.puzzleController.handlePlayedMove(uci);
            return;
        }
        this.afterCompletedMove(prevEval, true);
        if (this.gameMode === "lan_multiplayer") {
            const lm = this.game.lastMoves[0];
            if (lm) {
                this.lanController.broadcastLocalMove(lm.from, lm.to, lm.piece?.name || "Queen");
            }
        }
        this.refresh();
        this.triggerAIMove();
    }

    public refresh(): void {
        const previewSnap = this.getPreviewSnapshot();
        this.boardElement.repaint(previewSnap);

        if (this.secondBoardElement && this.dualBoardMode) {
            if (this.secondBoardElement.game !== this.game) this.secondBoardElement.game = this.game;
            if (this.secondBoardElement.isFlipped === this.boardElement.isFlipped) {
                this.secondBoardElement.setFlipped(!this.boardElement.isFlipped);
            } else {
                this.secondBoardElement.repaint(previewSnap);
            }
        }

        this.updatePlayerLabels();
        renderCapturedAndMaterial(this.game, this.boardElement.isFlipped, previewSnap);
        renderNotationList(this.game.moveHistory, this.moveQualities, this.getActivePly(), (ply) => this.scrubToPly(ply));
        const evalScore = renderEvaluationBar(this.game, previewSnap, this.engineEvalOverride);
        if (evalScore !== null && !previewSnap) this.lastEvalScore = evalScore;
        renderOpeningBanner(this.game.moveHistory, this.getActivePly());
        this.updateStatusBar();
        this.updateUndoRedoButtons();

        if (this.gameMode === "freeform") {
            if (this.freeformEditor.selectedSquare) {
                const { i, j } = this.freeformEditor.selectedSquare;
                this.boardElement.grid[i]?.[j]?.classList.add("highlighted");
                if (this.secondBoardElement && this.dualBoardMode) {
                    this.secondBoardElement.grid[i]?.[j]?.classList.add("highlighted");
                }
            }
            this.boardContainer.querySelector(".end-card")?.remove();
            return;
        }

        if (this.isViewingHistory()) {
            this.boardContainer.querySelector(".end-card")?.remove();
            return;
        }

        if (this.isGameOver()) {
            this.clock.pause();
            if (!this.endCardDismissed) this.showEndCard();
        } else if (this.game.state === "promotion") {
            this.clock.pause();
            this.askPromotionOption();
        } else {
            this.boardContainer.querySelector(".end-card")?.remove();
        }
    }

    public updatePlayerLabels(): void {
        renderPlayerLabels(
            this.game,
            this.gameMode,
            this.aiDifficulty,
            this.boardElement.isFlipped,
            this.whiteBotDifficulty,
            this.blackBotDifficulty,
            this.gameMode === "lan_multiplayer"
                ? {
                    myName: this.lanController.bridge.profile.displayName,
                    opponentName: this.lanController.getOpponentName(),
                    seat: this.lanController.getLocalSeat(),
                }
                : undefined
        );
    }

    public updateStatusBar(): void {
        renderStatusBar({
            game: this.game,
            gameMode: this.gameMode,
            aiDifficulty: this.aiDifficulty,
            activeBotKey: this.getActiveBotKey(),
            aiThinking: this.aiThinking,
            botVsBotPaused: this.botVsBotPaused,
            puzzleMessage: this.puzzleController.message,
            isViewingHistory: this.isViewingHistory(),
            activePly: this.getActivePly(),
            totalPlies: this.getTotalPlies(),
            editorTool: this.freeformEditor.tool,
            editorPalettePiece: this.freeformEditor.palettePiece,
            hasEditorSelection: this.freeformEditor.selectedSquare !== null,
            lanStatusText: this.gameMode === "lan_multiplayer" ? this.lanController.getTurnStatusText() : null
        });
    }

    public copyPGN(): void {
        copyMoveHistoryAsPGN(this.game.moveHistory);
    }

    public askPromotionOption(): void {
        const promotionCard = new PromotionCard(this, this.game);
        this.boardContainer.appendChild(promotionCard.element);
    }

    public showEndCard(): void {
        this.boardContainer.querySelector(".end-card")?.remove();
        const endCard = new EndCard(this, this.game);
        this.boardContainer.appendChild(endCard.element);
    }
}
