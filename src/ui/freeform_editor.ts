import { ChessGame } from "../core/chess_game.js";
import { BoardPosition } from "../core/board_position.js";
import type { WebChessGame } from "./web_chess_game.js";

export type EditorTool = "move" | "erase" | "place";

interface PaletteDragState {
    pointerId: number;
    startX: number;
    startY: number;
    name: string;
    colour: string;
    isDragging: boolean;
    ghost: HTMLImageElement | null;
}

export class FreeformEditor {
    public tool: EditorTool = "move";
    public palettePiece: { name: string; colour: string } | null = null;
    public selectedSquare: BoardPosition | null = null;
    private dragState: PaletteDragState | null = null;

    constructor(private controller: WebChessGame) {}

    public bindControls(): void {
        const btnToolMove = document.getElementById("btn-tool-move");
        const btnToolErase = document.getElementById("btn-tool-erase");
        const btnEditorStart = document.getElementById("btn-editor-start");
        const btnEditorClear = document.getElementById("btn-editor-clear");
        const btnPlayFromHere = document.getElementById("btn-play-from-here");
        const selectEditorPlayMode = document.getElementById("select-editor-playmode") as HTMLSelectElement | null;

        if (btnToolMove) {
            btnToolMove.addEventListener("click", () => this.setTool("move", null));
        }
        if (btnToolErase) {
            btnToolErase.addEventListener("click", () => this.setTool("erase", null));
        }
        if (btnEditorStart) {
            btnEditorStart.addEventListener("click", () => {
                this.controller.pushUndoSnapshot();
                this.controller.game = new ChessGame();
                this.controller.boardElement.game = this.controller.game;
                if (this.controller.secondBoardElement) {
                    this.controller.secondBoardElement.game = this.controller.game;
                }
                this.selectedSquare = null;
                this.controller.soundManager.playMove();
                this.controller.refresh();
            });
        }
        if (btnEditorClear) {
            btnEditorClear.addEventListener("click", () => {
                this.controller.pushUndoSnapshot();
                this.controller.game.clearBoardToKings();
                this.selectedSquare = null;
                this.controller.soundManager.playCapture();
                this.controller.refresh();
            });
        }

        document.querySelectorAll(".palette-piece-btn").forEach((btn) => {
            btn.addEventListener("dragstart", (e) => e.preventDefault());
            btn.addEventListener("click", () => {
                const name = btn.getAttribute("data-piece");
                const colour = btn.getAttribute("data-colour");
                if (name && colour) {
                    this.setTool("place", { name, colour });
                }
            });
            btn.addEventListener("pointerdown", (e: Event) => {
                const pe = e as PointerEvent;
                if (pe.button !== undefined && pe.button !== 0 && pe.pointerType === "mouse") return;
                const name = btn.getAttribute("data-piece");
                const colour = btn.getAttribute("data-colour");
                if (!name || !colour) return;
                pe.preventDefault();
                this.setTool("place", { name, colour });
                this.startPaletteDrag(pe, name, colour);
            });
        });

        window.addEventListener("pointermove", (e: PointerEvent) => this.handlePalettePointerMove(e), { passive: false });
        window.addEventListener("pointerup", (e: PointerEvent) => this.handlePalettePointerUp(e));
        window.addEventListener("pointercancel", (e: PointerEvent) => this.handlePalettePointerUp(e));

        if (selectEditorPlayMode) {
            selectEditorPlayMode.addEventListener("change", () => {
                this.controller.syncModePanels();
                this.controller.updateClockVisibility();
            });
        }
        if (btnPlayFromHere) {
            btnPlayFromHere.addEventListener("click", () => this.startCustomGame());
        }

        const selectPreset = document.getElementById("select-editor-preset") as HTMLSelectElement | null;
        if (selectPreset) {
            selectPreset.addEventListener("change", () => {
                const fen = selectPreset.value;
                if (!fen) return;
                this.controller.pushUndoSnapshot();
                this.controller.game.loadFEN(fen);
                const turnSelect = document.getElementById("select-editor-turn") as HTMLSelectElement | null;
                if (turnSelect) turnSelect.value = this.controller.game.getTurnPlayer();
                this.selectedSquare = null;
                this.controller.soundManager.playMove();
                this.controller.refresh();
                selectPreset.value = "";
            });
        }
    }

    public enterMode(): void {
        this.controller.cancelPendingAI();
        this.controller.clock.pause();
        this.controller.viewingPly = null;
        this.controller.endCardDismissed = true;
        this.selectedSquare = null;
        this.controller.game.state = "ongoing";
        this.controller.game.lastMoves = [];
        this.controller.game.moveTracker.active = false;
        this.controller.game.resetThreats();

        this.setTool("move", null);
        this.controller.syncModePanels();
        this.controller.updateClockVisibility();
        this.controller.refresh();
    }

    public setTool(tool: EditorTool, palettePiece: { name: string; colour: string } | null = null): void {
        this.tool = tool;
        this.palettePiece = palettePiece;
        this.selectedSquare = null;

        const btnToolMove = document.getElementById("btn-tool-move");
        const btnToolErase = document.getElementById("btn-tool-erase");
        if (btnToolMove) btnToolMove.classList.toggle("active", tool === "move");
        if (btnToolErase) btnToolErase.classList.toggle("active", tool === "erase");

        document.querySelectorAll(".palette-piece-btn").forEach((btn) => {
            const match = tool === "place" &&
                palettePiece &&
                btn.getAttribute("data-piece") === palettePiece.name &&
                btn.getAttribute("data-colour") === palettePiece.colour;
            btn.classList.toggle("active", Boolean(match));
        });

        this.controller.refresh();
    }

    public handleSelection(position: BoardPosition): void {
        if (this.tool === "erase") {
            this.handleErase(position);
            return;
        }

        if (this.tool === "place" && this.palettePiece) {
            const existing = this.controller.game.boardState[position.i]?.[position.j];
            if (existing && existing.name === this.palettePiece.name && existing.colour === this.palettePiece.colour) {
                this.handleErase(position);
            } else {
                this.placePiece(position, this.palettePiece.name, this.palettePiece.colour);
            }
            return;
        }

        const clickedPiece = this.controller.game.boardState[position.i]?.[position.j];
        if (this.selectedSquare) {
            if (this.selectedSquare.i === position.i && this.selectedSquare.j === position.j) {
                this.selectedSquare = null;
                this.controller.refresh();
            } else {
                this.handleDragDrop(this.selectedSquare, position);
            }
        } else if (clickedPiece && clickedPiece.name !== "empty") {
            this.selectedSquare = position;
            this.controller.refresh();
        }
    }

    public handleDragDrop(fromPos: BoardPosition, toPos: BoardPosition): void {
        this.controller.pushUndoSnapshot();
        const moved = this.controller.game.moveEditorPiece(fromPos.i, fromPos.j, toPos.i, toPos.j);
        this.selectedSquare = null;
        if (moved) {
            this.controller.soundManager.playMove();
        }
        this.controller.refresh();
    }

    public handleErase(pos: BoardPosition): void {
        const existing = this.controller.game.boardState[pos.i]?.[pos.j];
        if (existing && existing.name !== "empty") {
            this.controller.pushUndoSnapshot();
            this.controller.game.setEditorPiece(pos.i, pos.j, "empty", "");
            this.selectedSquare = null;
            this.controller.soundManager.playCapture();
            this.controller.refresh();
        }
    }

    public placePiece(position: BoardPosition, name: string, colour: string): void {
        this.controller.pushUndoSnapshot();
        this.controller.game.setEditorPiece(position.i, position.j, name, colour);
        this.selectedSquare = null;
        this.controller.soundManager.playMove();
        this.controller.refresh();
    }

    public startCustomGame(): void {
        const turnEl = document.getElementById("select-editor-turn") as HTMLSelectElement | null;
        const modeEl = document.getElementById("select-editor-playmode") as HTMLSelectElement | null;
        const startingColour = turnEl ? turnEl.value : "w";
        const targetMode = (modeEl ? modeEl.value : "pass_and_play") as "pass_and_play" | "vs_bot_white" | "vs_bot_black";

        const validation = this.controller.game.validateAndStartCustomGame(startingColour);
        if (!validation.valid) {
            this.controller.soundManager.playCheck();
            const statusEl = document.getElementById("status-bar");
            if (statusEl) {
                statusEl.innerText = validation.error || "Invalid custom board position.";
                statusEl.className = "status-bar check";
            }
            return;
        }

        this.controller.gameMode = targetMode;
        const selectMode = document.getElementById("select-mode") as HTMLSelectElement | null;
        if (selectMode) selectMode.value = targetMode;

        this.controller.undoStack = [];
        this.controller.redoStack = [];
        this.controller.moveQualities = [];
        this.controller.viewingPly = null;
        this.controller.endCardDismissed = false;
        this.selectedSquare = null;

        this.controller.syncModePanels();
        this.controller.updateClockVisibility();

        const isBot = this.controller.gameMode.startsWith("vs_bot");
        if (isBot) {
            this.controller.clock.pause();
            this.controller.clock.setTime(0);
        } else {
            const selectTime = document.getElementById("select-time") as HTMLSelectElement | null;
            if (selectTime && selectTime.value !== "custom") {
                this.controller.clock.setTime(parseInt(selectTime.value, 10));
            }
        }

        if (this.controller.dualBoardMode) {
            this.controller.boardElement.isFlipped = false;
        } else if (this.controller.gameMode === "vs_bot_black") {
            this.controller.boardElement.isFlipped = true;
        } else if (this.controller.gameMode === "vs_bot_white") {
            this.controller.boardElement.isFlipped = false;
        } else if (this.controller.gameMode === "pass_and_play" && this.controller.autoFlip) {
            this.controller.boardElement.isFlipped = startingColour === "b";
        }

        this.controller.boardElement.rebuildBoard();
        if (this.controller.secondBoardElement) {
            this.controller.secondBoardElement.isFlipped = !this.controller.boardElement.isFlipped;
            this.controller.secondBoardElement.rebuildBoard();
        }
        this.controller.updatePlayerLabels();
        this.controller.updateUndoRedoButtons();
        this.controller.soundManager.playMove();
        this.controller.refresh();
        this.controller.persistAutoSave();

        if (this.controller.isAITurn()) {
            this.controller.triggerAIMove();
        }
    }

    private startPaletteDrag(e: PointerEvent, name: string, colour: string): void {
        this.cancelPaletteDrag();
        this.dragState = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            name,
            colour,
            isDragging: false,
            ghost: null
        };
    }

    private handlePalettePointerMove(e: PointerEvent): void {
        if (!this.dragState || this.dragState.pointerId !== e.pointerId) return;

        const dx = e.clientX - this.dragState.startX;
        const dy = e.clientY - this.dragState.startY;

        if (!this.dragState.isDragging && Math.hypot(dx, dy) > 4) {
            this.dragState.isDragging = true;
            const boardRect = this.controller.boardContainer ? this.controller.boardContainer.getBoundingClientRect() : null;
            const tileSize = boardRect && boardRect.width > 0 ? boardRect.width / 8 : 64;

            const ghost = document.createElement("img");
            ghost.src = `assets/${this.dragState.name}_${this.dragState.colour}.png`;
            ghost.className = "chess-piece dragging-piece";
            ghost.style.width = `${tileSize}px`;
            ghost.style.height = `${tileSize}px`;
            if (this.controller.boardElement.tableMode && this.dragState.colour === "b") {
                ghost.style.transform = "rotate(180deg)";
            }
            document.body.appendChild(ghost);
            this.dragState.ghost = ghost;
        }

        if (this.dragState.isDragging && this.dragState.ghost) {
            if (e.cancelable) e.preventDefault();
            const ghost = this.dragState.ghost;
            const rect = ghost.getBoundingClientRect();
            ghost.style.left = `${e.clientX - rect.width / 2}px`;
            ghost.style.top = `${e.clientY - rect.height / 2}px`;

            document.querySelectorAll(".drop-target-hover").forEach(el => el.classList.remove("drop-target-hover"));
            ghost.style.display = "none";
            const elUnder = document.elementFromPoint(e.clientX, e.clientY);
            ghost.style.display = "";
            const hoverTile = elUnder ? elUnder.closest(".boardtile") : null;
            if (hoverTile) hoverTile.classList.add("drop-target-hover");
        }
    }

    private handlePalettePointerUp(e: PointerEvent): void {
        if (!this.dragState || this.dragState.pointerId !== e.pointerId) return;

        document.querySelectorAll(".drop-target-hover").forEach(el => el.classList.remove("drop-target-hover"));

        if (this.dragState.isDragging && this.dragState.ghost) {
            this.dragState.ghost.style.display = "none";
            const elUnder = document.elementFromPoint(e.clientX, e.clientY);
            const targetTile = elUnder ? elUnder.closest(".boardtile") as HTMLElement | null : null;

            if (targetTile && targetTile.dataset.row !== undefined && targetTile.dataset.col !== undefined) {
                const targetI = parseInt(targetTile.dataset.row, 10);
                const targetJ = parseInt(targetTile.dataset.col, 10);
                this.placePiece(new BoardPosition(targetI, targetJ), this.dragState.name, this.dragState.colour);
            }
        }

        this.cancelPaletteDrag();
    }

    private cancelPaletteDrag(): void {
        document.querySelectorAll(".drop-target-hover").forEach(el => el.classList.remove("drop-target-hover"));
        if (this.dragState && this.dragState.ghost) {
            this.dragState.ghost.remove();
        }
        this.dragState = null;
    }
}
