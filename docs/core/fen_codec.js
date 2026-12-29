import { King } from "../pieces/king.js";
import { Pawn } from "../pieces/pawn.js";
import { Bishop } from "../pieces/bishop.js";
import { Rook } from "../pieces/rook.js";
import { Knight } from "../pieces/knight.js";
import { Queen } from "../pieces/queen.js";
import { EmptyPiece } from "../pieces/empty_piece.js";
/** Serialize the current game position into a standard 6-field FEN string. */
export function gameToFEN(game) {
    let fen = "";
    for (let i = 0; i < 8; i++) {
        let empty = 0;
        for (let j = 0; j < 8; j++) {
            const p = game.boardState[i][j];
            if (!p || p.name === "empty") {
                empty++;
            }
            else {
                if (empty > 0) {
                    fen += empty;
                    empty = 0;
                }
                const letter = p.name === "knight" ? "n" : p.name[0];
                fen += p.colour === "w" ? letter.toUpperCase() : letter.toLowerCase();
            }
        }
        if (empty > 0)
            fen += empty;
        if (i < 7)
            fen += "/";
    }
    fen += " " + game.getTurnPlayer();
    let castling = "";
    const wk = game.boardState[7][4];
    if (wk && wk.name === "king" && wk.hasMoved === false) {
        const wrK = game.boardState[7][7];
        if (wrK && wrK.name === "rook" && wrK.hasMoved === false)
            castling += "K";
        const wrQ = game.boardState[7][0];
        if (wrQ && wrQ.name === "rook" && wrQ.hasMoved === false)
            castling += "Q";
    }
    const bk = game.boardState[0][4];
    if (bk && bk.name === "king" && bk.hasMoved === false) {
        const brK = game.boardState[0][7];
        if (brK && brK.name === "rook" && brK.hasMoved === false)
            castling += "k";
        const brQ = game.boardState[0][0];
        if (brQ && brQ.name === "rook" && brQ.hasMoved === false)
            castling += "q";
    }
    fen += " " + (castling || "-");
    let ep = "-";
    if (game.lastMoves && game.lastMoves.length > 0) {
        const lm = game.lastMoves[0];
        if (lm.piece && lm.piece.name === "pawn" && Math.abs(lm.from.i - lm.to.i) === 2) {
            const epRank = (lm.from.i + lm.to.i) / 2;
            ep = String.fromCharCode(97 + lm.from.j) + (8 - epRank);
        }
    }
    fen += " " + ep;
    fen += " " + (game.halfmoveClock || 0);
    fen += " " + (Math.floor(game.turncount / 2) + 1);
    return fen;
}
/** Parse a standard 6-field FEN string into the given ChessGame instance. */
export function loadFENIntoGame(game, fen) {
    const parts = fen.trim().split(/\s+/);
    const placement = parts[0];
    const activeCol = parts[1] || "w";
    const castling = parts[2] || "-";
    const epSquare = parts[3] || "-";
    const halfmove = Math.max(0, parseInt(parts[4] || "0", 10) || 0);
    const fullmove = Math.max(1, parseInt(parts[5] || "1", 10) || 1);
    game.clearObservers();
    const rows = placement.split("/");
    for (let i = 0; i < 8; i++) {
        let j = 0;
        for (const char of rows[i]) {
            if (char >= "1" && char <= "8") {
                const count = parseInt(char, 10);
                for (let c = 0; c < count; c++) {
                    game.boardState[i][j] = new EmptyPiece(game, i, j);
                    j++;
                }
            }
            else {
                const col = char === char.toUpperCase() ? "w" : "b";
                const lower = char.toLowerCase();
                let piece;
                switch (lower) {
                    case "p":
                        piece = new Pawn(game, col, i, j);
                        piece.hasMoved = !((col === "w" && i === 6) || (col === "b" && i === 1));
                        break;
                    case "n":
                        piece = new Knight(game, col, i, j);
                        break;
                    case "b":
                        piece = new Bishop(game, col, i, j);
                        break;
                    case "r":
                        piece = new Rook(game, col, i, j);
                        piece.hasMoved = true;
                        break;
                    case "q":
                        piece = new Queen(game, col, i, j);
                        break;
                    case "k":
                        piece = new King(game, col, i, j);
                        piece.hasMoved = true;
                        break;
                    default:
                        piece = new EmptyPiece(game, i, j);
                        break;
                }
                game.boardState[i][j] = piece;
                j++;
            }
        }
    }
    // Restore castling rights from FEN field 3
    const wk = game.boardState[7]?.[4];
    if (wk instanceof King && wk.colour === "w" && (castling.includes("K") || castling.includes("Q"))) {
        wk.hasMoved = false;
        const wrK = game.boardState[7]?.[7];
        if (castling.includes("K") && wrK instanceof Rook && wrK.colour === "w")
            wrK.hasMoved = false;
        const wrQ = game.boardState[7]?.[0];
        if (castling.includes("Q") && wrQ instanceof Rook && wrQ.colour === "w")
            wrQ.hasMoved = false;
    }
    const bk = game.boardState[0]?.[4];
    if (bk instanceof King && bk.colour === "b" && (castling.includes("k") || castling.includes("q"))) {
        bk.hasMoved = false;
        const brK = game.boardState[0]?.[7];
        if (castling.includes("k") && brK instanceof Rook && brK.colour === "b")
            brK.hasMoved = false;
        const brQ = game.boardState[0]?.[0];
        if (castling.includes("q") && brQ instanceof Rook && brQ.colour === "b")
            brQ.hasMoved = false;
    }
    game.turncount = (fullmove - 1) * 2 + (activeCol === "w" ? 0 : 1);
    // Restore en passant target square from FEN field 4
    if (epSquare !== "-" && /^[a-h][36]$/.test(epSquare)) {
        const epFile = epSquare.charCodeAt(0) - 97;
        const epRank = parseInt(epSquare[1], 10);
        const pawnRow = epRank === 3 ? 4 : 3;
        const epPawn = game.boardState[pawnRow]?.[epFile];
        if (epPawn instanceof Pawn && epPawn.colour !== activeCol) {
            epPawn.enPassantTurn = game.turncount;
        }
    }
    game.lastMoves = [];
    game.moveHistory = [];
    game.capturedPieces = { w: [], b: [] };
    game.halfmoveClock = halfmove;
    game.state = "ongoing";
    game.positionHistory = [];
    game.updateState();
    game.positionHistory = [game.getPositionKey()];
    game.fenHistory = [fen.trim()];
}
