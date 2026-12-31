import { ChessGame, GameSnapshot } from "../core/chess_game.js";
import { ChessClock } from "../core/chess_clock.js";
import { AIPlayer } from "../ai/ai_player.js";
import { detectOpening } from "../ai/opening_book.js";
import { GameMode, MoveQuality, MoveQualityRecord } from "./storage.js";
import type { WebChessGame } from "./web_chess_game.js";

export function getBadgeSymbol(quality: MoveQuality): string {
    switch (quality) {
        case "best": return "!";
        case "good": return "!";
        case "inaccuracy": return "?!";
        case "mistake": return "?";
        case "blunder": return "??";
    }
}

export interface AccuracySummary {
    whiteAccuracy: number | null;
    blackAccuracy: number | null;
    whiteBlunders: number;
    blackBlunders: number;
}

export function computeAccuracyStats(moveQualities: MoveQualityRecord[]): AccuracySummary {
    const scoreFor = (q: MoveQuality): number => {
        switch (q) {
            case "best": return 100;
            case "good": return 88;
            case "inaccuracy": return 68;
            case "mistake": return 42;
            case "blunder": return 12;
        }
    };

    let wSum = 0, wCount = 0, wBlunders = 0;
    let bSum = 0, bCount = 0, bBlunders = 0;

    moveQualities.forEach((rec, idx) => {
        const s = scoreFor(rec.quality);
        if (idx % 2 === 0) {
            wSum += s;
            wCount += 1;
            if (rec.quality === "blunder") wBlunders += 1;
        } else {
            bSum += s;
            bCount += 1;
            if (rec.quality === "blunder") bBlunders += 1;
        }
    });

    return {
        whiteAccuracy: wCount > 0 ? Math.round(wSum / wCount) : null,
        blackAccuracy: bCount > 0 ? Math.round(bSum / bCount) : null,
        whiteBlunders: wBlunders,
        blackBlunders: bBlunders
    };
}

export function renderClockDisplay(
    whiteTime: number,
    blackTime: number,
    activePlayer: string,
    isFlipped: boolean,
    isRunning: boolean
): void {
    const topTime = isFlipped ? whiteTime : blackTime;
    const bottomTime = isFlipped ? blackTime : whiteTime;
    const topPlayer = isFlipped ? "w" : "b";
    const bottomPlayer = isFlipped ? "b" : "w";

    const topClockEl = document.getElementById("clock-top");
    const bottomClockEl = document.getElementById("clock-bottom");

    if (topClockEl) {
        topClockEl.innerText = ChessClock.formatTime(topTime);
        topClockEl.classList.toggle("low-time", topTime <= 30 && topTime > 0);
        topClockEl.classList.toggle("active-clock", activePlayer === topPlayer && isRunning);
    }

    if (bottomClockEl) {
        bottomClockEl.innerText = ChessClock.formatTime(bottomTime);
        bottomClockEl.classList.toggle("low-time", bottomTime <= 30 && bottomTime > 0);
        bottomClockEl.classList.toggle("active-clock", activePlayer === bottomPlayer && isRunning);
    }
}

export function renderClockVisibility(gameMode: GameMode, initialTime: number): void {
    const topClockEl = document.getElementById("clock-top");
    const bottomClockEl = document.getElementById("clock-bottom");
    const hideClock = gameMode === "freeform" || gameMode === "bot_vs_bot" || initialTime <= 0;

    if (topClockEl) topClockEl.style.display = hideClock ? "none" : "";
    if (bottomClockEl) bottomClockEl.style.display = hideClock ? "none" : "";
}

export function renderModePanels(gameMode: GameMode): void {
    const isFreeform = gameMode === "freeform";
    const isBotVsBot = gameMode === "bot_vs_bot";
    const isLan = gameMode === "lan_multiplayer";
    const editorPlayModeEl = document.getElementById("select-editor-playmode") as HTMLSelectElement | null;
    const effectiveMode = isFreeform && editorPlayModeEl ? editorPlayModeEl.value : gameMode;
    const isSingleBot = effectiveMode.startsWith("vs_bot");

    const rowDifficulty = document.getElementById("row-difficulty");
    const rowBotWhite = document.getElementById("row-bot-white");
    const rowBotBlack = document.getElementById("row-bot-black");
    const rowBotVsBotCtrl = document.getElementById("row-bot-vs-bot-controls");
    const rowTime = document.getElementById("row-time");
    const freeformCard = document.getElementById("freeform-card");
    const lanCard = document.getElementById("lan-card");
    const historyCard = document.getElementById("history-card");

    if (rowDifficulty) rowDifficulty.style.display = isSingleBot ? "flex" : "none";
    if (rowBotWhite) rowBotWhite.style.display = isBotVsBot ? "flex" : "none";
    if (rowBotBlack) rowBotBlack.style.display = isBotVsBot ? "flex" : "none";
    if (rowBotVsBotCtrl) rowBotVsBotCtrl.style.display = isBotVsBot ? "flex" : "none";
    if (rowTime) rowTime.style.display = (isFreeform || isBotVsBot) ? "none" : "flex";
    if (freeformCard) freeformCard.style.display = isFreeform ? "flex" : "none";
    if (lanCard) lanCard.style.display = isLan ? "flex" : "none";
    if (historyCard) historyCard.style.display = isFreeform ? "none" : "flex";
}

export function renderEvaluationBar(
    game: ChessGame,
    previewSnap: GameSnapshot | null,
    engineEvalOverride?: { scoreCp: number | null; mateIn: number | null } | null
): number | null {
    const fillEl = document.getElementById("eval-bar-fill");
    const scoreEl = document.getElementById("eval-bar-score");
    const wrapperEl = document.getElementById("eval-bar-wrapper");
    if (!fillEl || !scoreEl || !wrapperEl) return null;

    if (!previewSnap && game.state === "checkmate") {
        const winner = game.turncount % 2 === 0 ? "b" : "w";
        if (winner === "w") {
            fillEl.style.height = "100%";
            scoreEl.innerText = "+M";
            wrapperEl.classList.remove("black-winning");
        } else {
            fillEl.style.height = "0%";
            scoreEl.innerText = "-M";
            wrapperEl.classList.add("black-winning");
        }
        return winner === "w" ? 15000 : -15000;
    }

    if (!previewSnap && engineEvalOverride && engineEvalOverride.mateIn !== null) {
        const m = engineEvalOverride.mateIn;
        fillEl.style.height = m > 0 ? "96%" : "4%";
        scoreEl.innerText = m > 0 ? `+M${Math.abs(m)}` : `-M${Math.abs(m)}`;
        wrapperEl.classList.toggle("black-winning", m < 0);
        return m > 0 ? 15000 - Math.abs(m) : -15000 + Math.abs(m);
    }

    let evalScore: number;
    if (!previewSnap && engineEvalOverride && engineEvalOverride.scoreCp !== null) {
        evalScore = engineEvalOverride.scoreCp;
    } else if (previewSnap && previewSnap.evalScore !== undefined) {
        evalScore = previewSnap.evalScore;
    } else {
        evalScore = AIPlayer.evaluateBoard(game.boardState);
    }

    const whitePercent = Math.max(5, Math.min(95, 50 + evalScore / 25));
    fillEl.style.height = `${whitePercent}%`;

    const pawns = (Math.abs(evalScore) / 100).toFixed(1);
    if (evalScore > 0) {
        scoreEl.innerText = `+${pawns}`;
        wrapperEl.classList.remove("black-winning");
    } else if (evalScore < 0) {
        scoreEl.innerText = `-${pawns}`;
        wrapperEl.classList.add("black-winning");
    } else {
        scoreEl.innerText = "0.0";
        wrapperEl.classList.remove("black-winning");
    }
    return evalScore;
}

export function renderOpeningBanner(moveHistory: string[], activePly: number): void {
    const banner = document.getElementById("opening-banner");
    const nameEl = document.getElementById("opening-name");
    if (!banner || !nameEl) return;

    const opening = detectOpening(moveHistory.slice(0, activePly));
    if (opening) {
        nameEl.innerText = opening;
        banner.style.display = "flex";
    } else {
        banner.style.display = "none";
    }
}

export function renderPlayerLabels(
    game: ChessGame,
    gameMode: GameMode,
    aiDifficulty: string,
    isFlipped: boolean,
    whiteBotDifficulty = "bot_2200",
    blackBotDifficulty = "bot_3000",
    lanLabels?: { myName: string; opponentName: string; seat: "w" | "b" | "spectator" }
): void {
    const topNameEl = document.getElementById("top-player-name");
    const bottomNameEl = document.getElementById("bottom-player-name");

    const topColour = isFlipped ? "White" : "Black";
    const bottomColour = isFlipped ? "Black" : "White";

    let topLabel = topColour;
    let bottomLabel = bottomColour;

    if (gameMode === "vs_bot_white") {
        const profile = AIPlayer.getProfile(aiDifficulty);
        topLabel = `${profile.name} (${profile.elo})`;
        bottomLabel = "You (White)";
    } else if (gameMode === "vs_bot_black") {
        const profile = AIPlayer.getProfile(aiDifficulty);
        topLabel = `${profile.name} (${profile.elo})`;
        bottomLabel = "You (Black)";
    } else if (gameMode === "bot_vs_bot") {
        const wProf = AIPlayer.getProfile(whiteBotDifficulty);
        const bProf = AIPlayer.getProfile(blackBotDifficulty);
        topLabel = isFlipped ? `${wProf.name} (${wProf.elo})` : `${bProf.name} (${bProf.elo})`;
        bottomLabel = isFlipped ? `${bProf.name} (${bProf.elo})` : `${wProf.name} (${wProf.elo})`;
    } else if (gameMode === "lan_multiplayer" && lanLabels) {
        if (lanLabels.seat === "spectator") {
            topLabel = isFlipped ? "White (LAN)" : "Black (LAN)";
            bottomLabel = isFlipped ? "Black (LAN)" : "White (LAN)";
        } else {
            const myText = `${lanLabels.myName} (${lanLabels.seat === "w" ? "White" : "Black"})`;
            const oppText = `${lanLabels.opponentName} (${lanLabels.seat === "w" ? "Black" : "White"})`;
            const iAmTop = (lanLabels.seat === "w" && isFlipped) || (lanLabels.seat === "b" && !isFlipped);
            topLabel = iAmTop ? myText : oppText;
            bottomLabel = iAmTop ? oppText : myText;
        }
    }

    if (topNameEl) topNameEl.innerText = topLabel;
    if (bottomNameEl) bottomNameEl.innerText = bottomLabel;

    const primaryBadge = document.getElementById("pov-badge-primary");
    const secondaryBadge = document.getElementById("pov-badge-secondary");
    const activeTurn = game.getTurnPlayer();
    const primaryColour = isFlipped ? "b" : "w";
    const secondaryColour = isFlipped ? "w" : "b";

    if (primaryBadge) {
        primaryBadge.innerText = isFlipped ? "Black POV" : "White POV";
        primaryBadge.classList.toggle("active-pov", gameMode !== "freeform" && activeTurn === primaryColour);
    }
    if (secondaryBadge) {
        secondaryBadge.innerText = isFlipped ? "White POV" : "Black POV";
        secondaryBadge.classList.toggle("active-pov", gameMode !== "freeform" && activeTurn === secondaryColour);
    }
}

export function renderCapturedAndMaterial(
    game: ChessGame,
    isFlipped: boolean,
    previewSnap: GameSnapshot | null
): void {
    const topTray = document.getElementById("top-captured");
    const bottomTray = document.getElementById("bottom-captured");
    const topAdvantage = document.getElementById("top-advantage");
    const bottomAdvantage = document.getElementById("bottom-advantage");

    let mat: { whiteScore: number; blackScore: number; advantage: string; diff: number };
    let capturedPiecesObj: { w: string[]; b: string[] };

    if (previewSnap && previewSnap.board && previewSnap.capturedPieces) {
        capturedPiecesObj = previewSnap.capturedPieces;
        const pieceScores: Record<string, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9 };
        let whiteScore = 0;
        let blackScore = 0;
        for (let i = 0; i < 8; i++) {
            for (let j = 0; j < 8; j++) {
                const p = previewSnap.board[i]?.[j];
                if (!p || p.name === "empty" || p.name === "king") continue;
                const s = pieceScores[p.name] || 0;
                if (p.colour === "w") whiteScore += s;
                else if (p.colour === "b") blackScore += s;
            }
        }
        const diff = whiteScore - blackScore;
        mat = {
            whiteScore,
            blackScore,
            advantage: diff > 0 ? "w" : (diff < 0 ? "b" : "equal"),
            diff: Math.abs(diff)
        };
    } else {
        mat = game.getMaterialCount();
        capturedPiecesObj = game.capturedPieces;
    }

    const topCapturedList = isFlipped ? capturedPiecesObj.w : capturedPiecesObj.b;
    const bottomCapturedList = isFlipped ? capturedPiecesObj.b : capturedPiecesObj.w;
    const topImgColour = isFlipped ? "b" : "w";
    const bottomImgColour = isFlipped ? "w" : "b";

    if (topTray) {
        topTray.innerHTML = "";
        topCapturedList.forEach(name => {
            const img = document.createElement("img");
            img.classList.add("mini-piece");
            img.src = `assets/${name}_${topImgColour}.png`;
            topTray.appendChild(img);
        });
    }

    if (bottomTray) {
        bottomTray.innerHTML = "";
        bottomCapturedList.forEach(name => {
            const img = document.createElement("img");
            img.classList.add("mini-piece");
            img.src = `assets/${name}_${bottomImgColour}.png`;
            bottomTray.appendChild(img);
        });
    }

    const topAdvantageIsMine = isFlipped ? (mat.advantage === "w") : (mat.advantage === "b");
    const bottomAdvantageIsMine = isFlipped ? (mat.advantage === "b") : (mat.advantage === "w");

    if (topAdvantage) {
        topAdvantage.innerText = (topAdvantageIsMine && mat.diff > 0) ? `+${mat.diff}` : "";
    }
    if (bottomAdvantage) {
        bottomAdvantage.innerText = (bottomAdvantageIsMine && mat.diff > 0) ? `+${mat.diff}` : "";
    }
}

export function renderNotationList(
    moveHistory: string[],
    moveQualities: MoveQualityRecord[],
    activePly: number,
    onJumpToPly: (ply: number) => void
): void {
    const listEl = document.getElementById("notation-list");
    if (!listEl) return;

    listEl.innerHTML = "";
    let activeRowEl: HTMLElement | null = null;

    for (let i = 0; i < moveHistory.length; i += 2) {
        const moveNum = Math.floor(i / 2) + 1;
        const whiteMove = moveHistory[i] || "";
        const blackMove = moveHistory[i + 1] || "";
        const whitePly = i + 1;
        const blackPly = i + 2;

        const whiteQual = moveQualities[i]?.quality;
        const blackQual = moveQualities[i + 1]?.quality;

        const row = document.createElement("div");
        row.classList.add("notation-row");

        const numSpan = document.createElement("span");
        numSpan.classList.add("notation-num");
        numSpan.innerText = `${moveNum}.`;

        const whiteSpan = document.createElement("span");
        whiteSpan.classList.add("notation-white", "clickable-move");
        if (activePly === whitePly) {
            whiteSpan.classList.add("active-move");
            activeRowEl = row;
        }
        whiteSpan.innerText = whiteMove;
        whiteSpan.title = `Jump to move ${moveNum}. ${whiteMove}`;
        whiteSpan.addEventListener("click", () => onJumpToPly(whitePly));
        if (whiteQual) {
            const badge = document.createElement("span");
            badge.className = `eval-badge ${whiteQual}`;
            badge.innerText = getBadgeSymbol(whiteQual);
            badge.title = whiteQual;
            whiteSpan.appendChild(badge);
        }

        const blackSpan = document.createElement("span");
        blackSpan.classList.add("notation-black");
        if (blackMove) {
            blackSpan.classList.add("clickable-move");
            if (activePly === blackPly) {
                blackSpan.classList.add("active-move");
                activeRowEl = row;
            }
            blackSpan.innerText = blackMove;
            blackSpan.title = `Jump to move ${moveNum}... ${blackMove}`;
            blackSpan.addEventListener("click", () => onJumpToPly(blackPly));
        }
        if (blackQual && blackMove) {
            const badge = document.createElement("span");
            badge.className = `eval-badge ${blackQual}`;
            badge.innerText = getBadgeSymbol(blackQual);
            badge.title = blackQual;
            blackSpan.appendChild(badge);
        }

        row.appendChild(numSpan);
        row.appendChild(whiteSpan);
        row.appendChild(blackSpan);
        listEl.appendChild(row);
    }

    if (activeRowEl) {
        const rowRect = activeRowEl.getBoundingClientRect();
        const listRect = listEl.getBoundingClientRect();
        if (rowRect.top < listRect.top) {
            listEl.scrollTop -= listRect.top - rowRect.top;
        } else if (rowRect.bottom > listRect.bottom) {
            listEl.scrollTop += rowRect.bottom - listRect.bottom;
        }
    } else {
        listEl.scrollTop = listEl.scrollHeight;
    }
}

export function renderUndoRedoButtons(
    canUndo: boolean,
    canRedo: boolean,
    activePly: number,
    totalPlies: number
): void {
    const btnUndo = document.getElementById("btn-undo") as HTMLButtonElement | null;
    const btnRedo = document.getElementById("btn-redo") as HTMLButtonElement | null;

    if (btnUndo) btnUndo.disabled = !canUndo;
    if (btnRedo) btnRedo.disabled = !canRedo;

    const btnNavFirst = document.getElementById("btn-nav-first") as HTMLButtonElement | null;
    const btnNavPrev = document.getElementById("btn-nav-prev") as HTMLButtonElement | null;
    const btnNavNext = document.getElementById("btn-nav-next") as HTMLButtonElement | null;
    const btnNavLast = document.getElementById("btn-nav-last") as HTMLButtonElement | null;

    if (btnNavFirst) btnNavFirst.disabled = activePly <= 0;
    if (btnNavPrev) btnNavPrev.disabled = activePly <= 0;
    if (btnNavNext) btnNavNext.disabled = activePly >= totalPlies;
    if (btnNavLast) btnNavLast.disabled = activePly >= totalPlies;
}

export interface StatusBarContext {
    game: ChessGame;
    gameMode: GameMode;
    aiDifficulty: string;
    activeBotKey?: string;
    aiThinking: boolean;
    botVsBotPaused?: boolean;
    puzzleMessage?: string | null;
    isViewingHistory: boolean;
    activePly: number;
    totalPlies: number;
    editorTool: "move" | "erase" | "place";
    editorPalettePiece: { name: string; colour: string } | null;
    hasEditorSelection: boolean;
    lanStatusText?: string | null;
}

export function renderStatusBar(ctx: StatusBarContext): void {
    const statusEl = document.getElementById("status-bar");
    if (!statusEl) return;

    if (ctx.puzzleMessage) {
        statusEl.innerText = ctx.puzzleMessage;
        statusEl.className = "status-bar";
        return;
    }

    if (ctx.gameMode === "freeform") {
        if (ctx.editorTool === "erase") {
            statusEl.innerText = "Freeform Erase — Tap any square to remove its piece";
        } else if (ctx.editorTool === "place" && ctx.editorPalettePiece) {
            const colName = ctx.editorPalettePiece.colour === "w" ? "White" : "Black";
            const pName = ctx.editorPalettePiece.name.charAt(0).toUpperCase() + ctx.editorPalettePiece.name.slice(1);
            statusEl.innerText = `Placing ${colName} ${pName} — Drag onto board or tap any square`;
        } else if (ctx.hasEditorSelection) {
            statusEl.innerText = "Tap any square to move selected piece";
        } else {
            statusEl.innerText = "Freeform Setup — Drag pieces from palette onto the board";
        }
        statusEl.className = "status-bar";
        return;
    }

    if (ctx.isViewingHistory) {
        const moveLabel = ctx.activePly === 0
            ? "Start Position"
            : `Move ${Math.ceil(ctx.activePly / 2)}${ctx.activePly % 2 === 1 ? "." : "..."} ${ctx.game.moveHistory[ctx.activePly - 1]}`;
        statusEl.innerText = `Viewing ${moveLabel} (${ctx.activePly}/${ctx.totalPlies}) — Click to resume`;
        statusEl.className = "status-bar viewing-history";
        return;
    }

    if (ctx.gameMode === "bot_vs_bot" && ctx.botVsBotPaused && ctx.game.state === "ongoing") {
        statusEl.innerText = "Bot vs Bot paused — Click Resume to continue";
        statusEl.className = "status-bar";
        return;
    }

    if (ctx.aiThinking) {
        const profile = AIPlayer.getProfile(ctx.activeBotKey || ctx.aiDifficulty);
        statusEl.innerText = `${profile.name} (${profile.elo}) is thinking...`;
        statusEl.className = "status-bar thinking";
        return;
    }

    const turn = ctx.game.getTurnPlayer() === "w" ? "White" : "Black";
    const king = ctx.game.getKingOfColour(ctx.game.getTurnPlayer());

    switch (ctx.game.state) {
        case "checkmate": {
            const winner = ctx.game.getTurnPlayer() === "w" ? "Black" : "White";
            statusEl.innerText = `Checkmate! ${winner} wins!`;
            statusEl.className = "status-bar checkmate";
            break;
        }
        case "stalemate":
            statusEl.innerText = "Draw by Stalemate!";
            statusEl.className = "status-bar draw";
            break;
        case "draw_insufficient":
            statusEl.innerText = "Draw by Insufficient Material!";
            statusEl.className = "status-bar draw";
            break;
        case "draw_fivefold":
            statusEl.innerText = "Draw by Fivefold Repetition!";
            statusEl.className = "status-bar draw";
            break;
        case "draw_repetition":
            statusEl.innerText = "Draw by Threefold Repetition!";
            statusEl.className = "status-bar draw";
            break;
        case "draw_75move":
            statusEl.innerText = "Draw by 75-Move Rule!";
            statusEl.className = "status-bar draw";
            break;
        case "draw_50move":
            statusEl.innerText = "Draw by 50-Move Rule!";
            statusEl.className = "status-bar draw";
            break;
        case "draw_agreement":
            statusEl.innerText = "Draw by Mutual Agreement!";
            statusEl.className = "status-bar draw";
            break;
        case "timeout": {
            const winner = ctx.game.getTurnPlayer() === "w" ? "Black" : "White";
            statusEl.innerText = `Time out! ${winner} wins!`;
            statusEl.className = "status-bar timeout";
            break;
        }
        case "resigned":
            statusEl.innerText = "Game ended by resignation.";
            statusEl.className = "status-bar checkmate";
            break;
        default:
            if (king.threatened) {
                statusEl.innerText = `${turn} is in check!`;
                statusEl.className = "status-bar check";
            } else if (ctx.gameMode === "lan_multiplayer" && ctx.lanStatusText) {
                statusEl.innerText = ctx.lanStatusText;
                statusEl.className = "status-bar";
            } else {
                statusEl.innerText = `${turn} to move`;
                statusEl.className = "status-bar";
            }
            break;
    }
}

export function buildFullPGN(controller: WebChessGame): string {
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, ".");
    let whiteName = "White";
    let blackName = "Black";
    if (controller.gameMode === "vs_bot_white") {
        const p = AIPlayer.getProfile(controller.aiDifficulty);
        whiteName = "You";
        blackName = `${p.name} (${p.elo})`;
    } else if (controller.gameMode === "vs_bot_black") {
        const p = AIPlayer.getProfile(controller.aiDifficulty);
        whiteName = `${p.name} (${p.elo})`;
        blackName = "You";
    } else if (controller.gameMode === "bot_vs_bot") {
        const pw = AIPlayer.getProfile(controller.whiteBotDifficulty);
        const pb = AIPlayer.getProfile(controller.blackBotDifficulty);
        whiteName = `${pw.name} (${pw.elo})`;
        blackName = `${pb.name} (${pb.elo})`;
    } else if (controller.gameMode === "lan_multiplayer") {
        const seat = controller.lanController.getLocalSeat();
        const myName = controller.lanController.bridge.profile.displayName;
        const oppName = controller.lanController.getOpponentName();
        whiteName = seat === "w" ? myName : oppName;
        blackName = seat === "b" ? myName : oppName;
    }

    let result = "*";
    if (controller.game.state === "checkmate" || controller.game.state === "timeout" || controller.game.state === "resigned") {
        const winner = controller.game.getTurnPlayer() === "w" ? "b" : "w";
        result = winner === "w" ? "1-0" : "0-1";
    } else if (controller.game.state.startsWith("draw_") || controller.game.state === "stalemate") {
        result = "1/2-1/2";
    }

    let moves = "";
    const hist = controller.game.moveHistory;
    for (let i = 0; i < hist.length; i += 2) {
        const moveNum = Math.floor(i / 2) + 1;
        moves += `${moveNum}. ${hist[i] || ""}${hist[i + 1] ? " " + hist[i + 1] : ""} `;
    }

    const headers = [
        `[Event "Casual Game"]`,
        `[Date "${today}"]`,
        `[White "${whiteName}"]`,
        `[Black "${blackName}"]`,
        `[Result "${result}"]`
    ];
    return `${headers.join("\n")}\n\n${(moves.trim() + " " + result).trim()}`;
}

export function copyMoveHistoryAsPGN(moveHistory: string[]): void {
    if (moveHistory.length === 0) return;

    let pgn = "";
    for (let i = 0; i < moveHistory.length; i += 2) {
        const moveNum = Math.floor(i / 2) + 1;
        const w = moveHistory[i] || "";
        const b = moveHistory[i + 1] || "";
        pgn += `${moveNum}. ${w} ${b} `.trim() + " ";
    }

    navigator.clipboard.writeText(pgn.trim()).then(() => {
        const btn = document.getElementById("btn-copy-pgn");
        if (btn) {
            const original = btn.innerText;
            btn.innerText = "Copied!";
            setTimeout(() => { btn.innerText = original; }, 1500);
        }
    }).catch(() => {});
}
