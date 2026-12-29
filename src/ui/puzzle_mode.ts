import { ChessGame } from "../core/chess_game.js";
import { BoardPosition } from "../core/board_position.js";
import { CHESS_PUZZLES, ChessPuzzle } from "../core/puzzles.js";
import { loadPuzzleProgress, savePuzzleProgress } from "./storage.js";
import type { WebChessGame } from "./web_chess_game.js";

export class PuzzleController {
    public activePuzzle: ChessPuzzle | null = null;
    public activeIndex = 0;
    public stepIndex = 0;
    public solvedCurrent = false;
    public failedAttempt = false;
    public message: string | null = null;

    constructor(private controller: WebChessGame) {}

    public start(index: number): void {
        const clamped = ((index % CHESS_PUZZLES.length) + CHESS_PUZZLES.length) % CHESS_PUZZLES.length;
        const puzzle = CHESS_PUZZLES[clamped];
        this.activeIndex = clamped;
        this.activePuzzle = puzzle;
        this.stepIndex = 0;
        this.solvedCurrent = false;
        this.failedAttempt = false;

        this.controller.cancelPendingAI();
        this.controller.clock.pause();
        this.controller.gameMode = "pass_and_play";
        this.controller.game = new ChessGame();
        this.controller.game.loadFEN(puzzle.fen);
        this.controller.boardElement.game = this.controller.game;
        if (this.controller.secondBoardElement) {
            this.controller.secondBoardElement.game = this.controller.game;
        }
        this.controller.undoStack = [];
        this.controller.redoStack = [];
        this.controller.moveQualities = [];
        this.controller.viewingPly = null;
        this.controller.endCardDismissed = true;
        this.controller.engineEvalOverride = null;

        const isBlackToMove = this.controller.game.getTurnPlayer() === "b";
        this.controller.boardElement.setFlipped(!this.controller.dualBoardMode && isBlackToMove);
        this.controller.boardElement.rebuildBoard();
        if (this.controller.secondBoardElement) {
            this.controller.secondBoardElement.setFlipped(!this.controller.boardElement.isFlipped);
            this.controller.secondBoardElement.rebuildBoard();
        }

        const banner = document.getElementById("puzzle-banner");
        const titleEl = document.getElementById("puzzle-banner-title");
        if (banner) banner.style.display = "flex";
        if (titleEl) titleEl.textContent = `${puzzle.title} (${puzzle.theme} · ${puzzle.difficulty})`;

        this.message = `Puzzle: ${puzzle.title} — ${isBlackToMove ? "Black" : "White"} to play`;
        this.controller.syncModePanels();
        this.controller.updateClockVisibility();
        this.controller.refresh();
    }

    public exit(silent = false): void {
        if (!this.activePuzzle) return;
        this.activePuzzle = null;
        this.message = null;
        this.solvedCurrent = false;
        this.failedAttempt = false;
        const banner = document.getElementById("puzzle-banner");
        if (banner) banner.style.display = "none";
        if (!silent) {
            this.controller.newGame();
        }
    }

    public next(): void {
        this.start(this.activeIndex + 1);
    }

    public showHint(): void {
        if (!this.activePuzzle || this.solvedCurrent) return;
        const expected = this.activePuzzle.solution[this.stepIndex];
        if (!expected) return;
        const fromJ = expected.charCodeAt(0) - 97;
        const fromI = 8 - parseInt(expected[1], 10);
        const toJ = expected.charCodeAt(2) - 97;
        const toI = 8 - parseInt(expected[3], 10);
        const piece = this.controller.game.boardState[fromI]?.[fromJ];
        if (piece && piece.name !== "empty") {
            this.controller.boardElement.showHint(piece, new BoardPosition(toI, toJ));
        }
        this.message = `Hint: ${this.activePuzzle.hint}`;
        this.controller.updateStatusBar();
    }

    /** Returns true if puzzle mode handled the move (caller should skip normal AI turn). */
    public handlePlayedMove(playedUci: string): boolean {
        if (!this.activePuzzle || this.solvedCurrent) return false;
        const expected = this.activePuzzle.solution[this.stepIndex];
        if (!expected) return false;

        const matches = playedUci === expected ||
            (expected.length === 4 && playedUci.slice(0, 4) === expected);

        if (!matches) {
            this.failedAttempt = true;
            const progress = loadPuzzleProgress();
            progress.streak = 0;
            progress.rating = Math.max(800, progress.rating - 10);
            savePuzzleProgress(progress);

            this.message = "Not the best move — try again!";
            this.controller.soundManager.playCheck();
            setTimeout(() => {
                if (this.activePuzzle && !this.solvedCurrent) {
                    this.controller.undo();
                    this.controller.refresh();
                }
            }, 420);
            return true;
        }

        this.stepIndex += 1;
        if (this.stepIndex >= this.activePuzzle.solution.length) {
            this.solvedCurrent = true;
            const progress = loadPuzzleProgress();
            const isNew = !progress.solvedIds.includes(this.activePuzzle.id);
            if (isNew) progress.solvedIds.push(this.activePuzzle.id);
            if (!this.failedAttempt) {
                progress.streak += 1;
                progress.bestStreak = Math.max(progress.bestStreak, progress.streak);
                progress.rating += this.activePuzzle.difficulty === "Hard" ? 25 : this.activePuzzle.difficulty === "Medium" ? 18 : 12;
            }
            savePuzzleProgress(progress);
            this.controller.soundManager.playGameEnd();
            this.message = `Solved! ${this.activePuzzle.title} (Streak: ${progress.streak}, Rating: ${progress.rating})`;
            this.controller.refresh();
            return true;
        }

        // Play forced opponent response
        const replyUci = this.activePuzzle.solution[this.stepIndex];
        this.message = "Good move! Keep going...";
        this.controller.refresh();
        setTimeout(() => {
            if (!this.activePuzzle || this.solvedCurrent) return;
            const fromJ = replyUci.charCodeAt(0) - 97;
            const fromI = 8 - parseInt(replyUci[1], 10);
            const toJ = replyUci.charCodeAt(2) - 97;
            const toI = 8 - parseInt(replyUci[3], 10);
            const piece = this.controller.game.boardState[fromI]?.[fromJ];
            const dest = piece?.possibleMoves.find(m => m.i === toI && m.j === toJ);
            if (piece && dest) {
                this.controller.pushUndoSnapshot();
                this.controller.game.makeMove(piece, dest);
                this.stepIndex += 1;
                this.controller.soundManager.playMove();
                this.message = `Your turn — find the winning continuation!`;
                this.controller.refresh();
            }
        }, 420);
        return true;
    }
}
