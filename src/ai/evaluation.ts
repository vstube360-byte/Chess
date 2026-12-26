import { Piece } from "../core/piece.js";
import { EmptyPiece } from "../pieces/empty_piece.js";

export interface SimplePiece {
    name: string;
    colour: string;
}

export const PIECE_VALUES: Record<string, number> = {
    pawn: 100,
    knight: 320,
    bishop: 330,
    rook: 500,
    queen: 900,
    king: 20000,
    empty: 0
};

export const PAWN_PST = [
    [ 0,  0,  0,  0,  0,  0,  0,  0],
    [50, 50, 50, 50, 50, 50, 50, 50],
    [10, 10, 20, 30, 30, 20, 10, 10],
    [ 5,  5, 10, 25, 25, 10,  5,  5],
    [ 0,  0,  0, 20, 20,  0,  0,  0],
    [ 5, -5,-10,  0,  0,-10, -5,  5],
    [ 5, 10, 10,-20,-20, 10, 10,  5],
    [ 0,  0,  0,  0,  0,  0,  0,  0]
];

export const KNIGHT_PST = [
    [-50,-40,-30,-30,-30,-30,-40,-50],
    [-40,-20,  0,  0,  0,  0,-20,-40],
    [-30,  0, 10, 15, 15, 10,  0,-30],
    [-30,  5, 15, 20, 20, 15,  5,-30],
    [-30,  0, 15, 20, 20, 15,  0,-30],
    [-30,  5, 10, 15, 15, 10,  5,-30],
    [-40,-20,  0,  5,  5,  0,-20,-40],
    [-50,-40,-30,-30,-30,-30,-40,-50]
];

export const BISHOP_PST = [
    [-20,-10,-10,-10,-10,-10,-10,-20],
    [-10,  0,  0,  0,  0,  0,  0,-10],
    [-10,  0,  5, 10, 10,  5,  0,-10],
    [-10,  5,  5, 10, 10,  5,  5,-10],
    [-10,  0, 10, 10, 10, 10,  0,-10],
    [-10, 10, 10, 10, 10, 10, 10,-10],
    [-10,  5,  0,  0,  0,  0,  5,-10],
    [-20,-10,-10,-10,-10,-10,-10,-20]
];

export const ROOK_PST = [
    [  0,  0,  0,  0,  0,  0,  0,  0],
    [  5, 10, 10, 10, 10, 10, 10,  5],
    [ -5,  0,  0,  0,  0,  0,  0, -5],
    [ -5,  0,  0,  0,  0,  0,  0, -5],
    [ -5,  0,  0,  0,  0,  0,  0, -5],
    [ -5,  0,  0,  0,  0,  0,  0, -5],
    [ -5,  0,  0,  0,  0,  0,  0, -5],
    [  0,  0,  0,  5,  5,  0,  0,  0]
];

export const QUEEN_PST = [
    [-20,-10,-10, -5, -5,-10,-10,-20],
    [-10,  0,  0,  0,  0,  0,  0,-10],
    [-10,  0,  5,  5,  5,  5,  0,-10],
    [ -5,  0,  5,  5,  5,  5,  0, -5],
    [  0,  0,  5,  5,  5,  5,  0, -5],
    [-10,  5,  5,  5,  5,  5,  0,-10],
    [-10,  0,  5,  0,  0,  0,  0,-10],
    [-20,-10,-10, -5, -5,-10,-10,-20]
];

export const KING_PST_MID = [
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-20,-30,-30,-40,-40,-30,-30,-20],
    [-10,-20,-20,-20,-20,-20,-20,-10],
    [ 20, 20,  0,  0,  0,  0, 20, 20],
    [ 20, 30, 10,  0,  0, 10, 30, 20]
];

export const KING_PST_END = [
    [-50,-40,-30,-20,-20,-30,-40,-50],
    [-30,-20,-10,  0,  0,-10,-20,-30],
    [-30,-10, 20, 30, 30, 20,-10,-30],
    [-30,-10, 30, 40, 40, 30,-10,-30],
    [-30,-10, 30, 40, 40, 30,-10,-30],
    [-30,-10, 20, 30, 30, 20,-10,-30],
    [-30,-30,  0,  0,  0,  0,-30,-30],
    [-50,-30,-30,-30,-30,-30,-30,-50]
];

export function evaluateGrid(board: (SimplePiece | null)[][]): number {
    let whiteNonPawns = 0;
    let blackNonPawns = 0;
    let whiteBishops = 0;
    let blackBishops = 0;

    const whitePawnsPerCol = new Array<number>(8).fill(0);
    const blackPawnsPerCol = new Array<number>(8).fill(0);

    for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 8; j++) {
            const p = board[i][j];
            if (!p || p.name === "empty") continue;
            const val = PIECE_VALUES[p.name] || 0;
            if (p.colour === "w") {
                if (p.name !== "pawn" && p.name !== "king") whiteNonPawns += val;
                if (p.name === "bishop") whiteBishops++;
                if (p.name === "pawn") whitePawnsPerCol[j]++;
            } else {
                if (p.name !== "pawn" && p.name !== "king") blackNonPawns += val;
                if (p.name === "bishop") blackBishops++;
                if (p.name === "pawn") blackPawnsPerCol[j]++;
            }
        }
    }

    const isEndgame = (whiteNonPawns + blackNonPawns) < 2400;
    let score = 0;

    for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 8; j++) {
            const p = board[i][j];
            if (!p || p.name === "empty") continue;
            const val = PIECE_VALUES[p.name] || 0;
            let positional = 0;
            const row = p.colour === "w" ? i : 7 - i;
            const col = p.colour === "w" ? j : 7 - j;

            if (p.name === "pawn") {
                positional = PAWN_PST[row][col];
            } else if (p.name === "knight") {
                positional = KNIGHT_PST[row][col];
            } else if (p.name === "bishop") {
                positional = BISHOP_PST[row][col];
            } else if (p.name === "rook") {
                positional = ROOK_PST[row][col];
                const mine = p.colour === "w" ? whitePawnsPerCol[j] : blackPawnsPerCol[j];
                const opp = p.colour === "w" ? blackPawnsPerCol[j] : whitePawnsPerCol[j];
                if (mine === 0) positional += opp === 0 ? 25 : 15;
            } else if (p.name === "queen") {
                positional = QUEEN_PST[row][col];
            } else if (p.name === "king") {
                positional = isEndgame ? KING_PST_END[row][col] : KING_PST_MID[row][col];
            }

            score += p.colour === "w" ? (val + positional) : -(val + positional);
        }
    }

    if (whiteBishops >= 2) score += 40;
    if (blackBishops >= 2) score -= 40;

    for (let col = 0; col < 8; col++) {
        if (whitePawnsPerCol[col] > 1) score -= (whitePawnsPerCol[col] - 1) * 18;
        if (blackPawnsPerCol[col] > 1) score += (blackPawnsPerCol[col] - 1) * 18;
    }

    return score;
}

export function evaluateBoard(boardState: Piece[][]): number {
    const grid: (SimplePiece | null)[][] = boardState.map(row =>
        row.map(p => (p instanceof EmptyPiece ? null : { name: p.name, colour: p.colour }))
    );
    return evaluateGrid(grid);
}

export function isGridSquareAttacked(
    board: (SimplePiece | null)[][],
    targetI: number,
    targetJ: number,
    byColour: string
): boolean {
    const pawnRow = byColour === "w" ? targetI + 1 : targetI - 1;
    if (pawnRow >= 0 && pawnRow < 8) {
        for (const col of [targetJ - 1, targetJ + 1]) {
            if (col >= 0 && col < 8) {
                const p = board[pawnRow][col];
                if (p && p.name === "pawn" && p.colour === byColour) return true;
            }
        }
    }

    const knightOffsets = [
        [-2, -1], [-2, 1], [-1, -2], [-1, 2],
        [1, -2], [1, 2], [2, -1], [2, 1]
    ];
    for (const [di, dj] of knightOffsets) {
        const ni = targetI + di, nj = targetJ + dj;
        if (ni >= 0 && ni < 8 && nj >= 0 && nj < 8) {
            const p = board[ni][nj];
            if (p && p.name === "knight" && p.colour === byColour) return true;
        }
    }

    for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
            if (di === 0 && dj === 0) continue;
            const ki = targetI + di, kj = targetJ + dj;
            if (ki >= 0 && ki < 8 && kj >= 0 && kj < 8) {
                const p = board[ki][kj];
                if (p && p.name === "king" && p.colour === byColour) return true;
            }
        }
    }

    const straightDirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [di, dj] of straightDirs) {
        for (let step = 1; step < 8; step++) {
            const ni = targetI + di * step, nj = targetJ + dj * step;
            if (ni < 0 || ni >= 8 || nj < 0 || nj >= 8) break;
            const p = board[ni][nj];
            if (p && p.name !== "empty") {
                if (p.colour === byColour && (p.name === "rook" || p.name === "queen")) return true;
                break;
            }
        }
    }

    const diagDirs = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    for (const [di, dj] of diagDirs) {
        for (let step = 1; step < 8; step++) {
            const ni = targetI + di * step, nj = targetJ + dj * step;
            if (ni < 0 || ni >= 8 || nj < 0 || nj >= 8) break;
            const p = board[ni][nj];
            if (p && p.name !== "empty") {
                if (p.colour === byColour && (p.name === "bishop" || p.name === "queen")) return true;
                break;
            }
        }
    }

    return false;
}

export function isSquareAttacked(boardState: Piece[][], targetI: number, targetJ: number, byColour: string): boolean {
    const grid: (SimplePiece | null)[][] = boardState.map(row =>
        row.map(p => (p instanceof EmptyPiece ? null : { name: p.name, colour: p.colour }))
    );
    return isGridSquareAttacked(grid, targetI, targetJ, byColour);
}
