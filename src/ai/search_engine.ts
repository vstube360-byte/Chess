import { ChessGame } from "../core/chess_game.js";
import { EmptyPiece } from "../pieces/empty_piece.js";
import {
    PIECE_VALUES,
    SimplePiece,
    evaluateGrid,
    isGridSquareAttacked
} from "./evaluation.js";

export interface SearchState {
    board: (SimplePiece | null)[][];
    castling: { K: boolean; Q: boolean; k: boolean; q: boolean };
    ep: { i: number; j: number } | null;
}

export interface SearchMove {
    fromI: number;
    fromJ: number;
    toI: number;
    toJ: number;
    promo?: string;
    isEp?: boolean;
    isCastle?: boolean;
    captureVal: number;
}

export function buildSearchState(game: ChessGame): SearchState {
    const board: (SimplePiece | null)[][] = [];
    for (let i = 0; i < 8; i++) {
        const row: (SimplePiece | null)[] = [];
        for (let j = 0; j < 8; j++) {
            const p = game.boardState[i][j];
            row.push(p instanceof EmptyPiece ? null : { name: p.name, colour: p.colour });
        }
        board.push(row);
    }

    const fenParts = (game.toFEN ? game.toFEN() : "").split(/\s+/);
    const castleStr = fenParts[2] || "-";
    const epStr = fenParts[3] || "-";
    let ep: { i: number; j: number } | null = null;
    if (epStr !== "-" && /^[a-h][36]$/.test(epStr)) {
        ep = { i: 8 - parseInt(epStr[1], 10), j: epStr.charCodeAt(0) - 97 };
    }

    return {
        board,
        castling: {
            K: castleStr.includes("K"),
            Q: castleStr.includes("Q"),
            k: castleStr.includes("k"),
            q: castleStr.includes("q")
        },
        ep
    };
}

function findKing(board: (SimplePiece | null)[][], colour: string): { i: number; j: number } | null {
    for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 8; j++) {
            const p = board[i][j];
            if (p && p.name === "king" && p.colour === colour) return { i, j };
        }
    }
    return null;
}

export function applySearchMove(state: SearchState, move: Omit<SearchMove, "captureVal">): SearchState {
    const board = state.board.map(row => row.slice());
    const castling = { ...state.castling };
    const piece = board[move.fromI][move.fromJ];
    if (!piece) return { board, castling, ep: null };

    board[move.fromI][move.fromJ] = null;
    if (move.isEp) {
        board[move.fromI][move.toJ] = null;
    }
    if (move.isCastle) {
        if (move.toJ === 6) {
            board[move.fromI][5] = board[move.fromI][7];
            board[move.fromI][7] = null;
        } else if (move.toJ === 2) {
            board[move.fromI][3] = board[move.fromI][0];
            board[move.fromI][0] = null;
        }
    }

    board[move.toI][move.toJ] = move.promo ? { name: move.promo, colour: piece.colour } : piece;

    if (piece.name === "king") {
        if (piece.colour === "w") { castling.K = false; castling.Q = false; }
        else { castling.k = false; castling.q = false; }
    }
    if ((move.fromI === 7 && move.fromJ === 7) || (move.toI === 7 && move.toJ === 7)) castling.K = false;
    if ((move.fromI === 7 && move.fromJ === 0) || (move.toI === 7 && move.toJ === 0)) castling.Q = false;
    if ((move.fromI === 0 && move.fromJ === 7) || (move.toI === 0 && move.toJ === 7)) castling.k = false;
    if ((move.fromI === 0 && move.fromJ === 0) || (move.toI === 0 && move.toJ === 0)) castling.q = false;

    let ep: { i: number; j: number } | null = null;
    if (piece.name === "pawn" && Math.abs(move.toI - move.fromI) === 2) {
        ep = { i: (move.fromI + move.toI) / 2, j: move.fromJ };
    }

    return { board, castling, ep };
}

export function generateSearchLegalMoves(state: SearchState, colour: string): SearchMove[] {
    const enemy = colour === "w" ? "b" : "w";
    const pseudo: SearchMove[] = [];
    const board = state.board;

    const addSlide = (i: number, j: number, dirs: number[][]) => {
        for (const [di, dj] of dirs) {
            for (let step = 1; step < 8; step++) {
                const ni = i + di * step, nj = j + dj * step;
                if (ni < 0 || ni >= 8 || nj < 0 || nj >= 8) break;
                const t = board[ni][nj];
                if (!t) {
                    pseudo.push({ fromI: i, fromJ: j, toI: ni, toJ: nj, captureVal: 0 });
                } else {
                    if (t.colour !== colour) {
                        pseudo.push({ fromI: i, fromJ: j, toI: ni, toJ: nj, captureVal: PIECE_VALUES[t.name] || 0 });
                    }
                    break;
                }
            }
        }
    };

    for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 8; j++) {
            const p = board[i][j];
            if (!p || p.colour !== colour) continue;

            if (p.name === "pawn") {
                const dir = colour === "w" ? -1 : 1;
                const startRow = colour === "w" ? 6 : 1;
                const promoRow = colour === "w" ? 0 : 7;
                const ni = i + dir;
                if (ni >= 0 && ni < 8) {
                    if (!board[ni][j]) {
                        if (ni === promoRow) {
                            pseudo.push({ fromI: i, fromJ: j, toI: ni, toJ: j, promo: "queen", captureVal: 800 });
                            pseudo.push({ fromI: i, fromJ: j, toI: ni, toJ: j, promo: "knight", captureVal: 220 });
                        } else {
                            pseudo.push({ fromI: i, fromJ: j, toI: ni, toJ: j, captureVal: 0 });
                            if (i === startRow && !board[i + dir * 2][j]) {
                                pseudo.push({ fromI: i, fromJ: j, toI: i + dir * 2, toJ: j, captureVal: 0 });
                            }
                        }
                    }
                    for (const dj of [-1, 1]) {
                        const nj = j + dj;
                        if (nj < 0 || nj >= 8) continue;
                        const t = board[ni][nj];
                        if (t && t.colour === enemy) {
                            const capVal = PIECE_VALUES[t.name] || 0;
                            if (ni === promoRow) {
                                pseudo.push({ fromI: i, fromJ: j, toI: ni, toJ: nj, promo: "queen", captureVal: capVal + 800 });
                                pseudo.push({ fromI: i, fromJ: j, toI: ni, toJ: nj, promo: "knight", captureVal: capVal + 220 });
                            } else {
                                pseudo.push({ fromI: i, fromJ: j, toI: ni, toJ: nj, captureVal: capVal });
                            }
                        } else if (state.ep && state.ep.i === ni && state.ep.j === nj) {
                            pseudo.push({ fromI: i, fromJ: j, toI: ni, toJ: nj, isEp: true, captureVal: 100 });
                        }
                    }
                }
            } else if (p.name === "knight") {
                const offsets = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
                for (const [di, dj] of offsets) {
                    const ni = i + di, nj = j + dj;
                    if (ni < 0 || ni >= 8 || nj < 0 || nj >= 8) continue;
                    const t = board[ni][nj];
                    if (!t || t.colour === enemy) {
                        pseudo.push({ fromI: i, fromJ: j, toI: ni, toJ: nj, captureVal: t ? (PIECE_VALUES[t.name] || 0) : 0 });
                    }
                }
            } else if (p.name === "bishop") {
                addSlide(i, j, [[-1, -1], [-1, 1], [1, -1], [1, 1]]);
            } else if (p.name === "rook") {
                addSlide(i, j, [[-1, 0], [1, 0], [0, -1], [0, 1]]);
            } else if (p.name === "queen") {
                addSlide(i, j, [[-1, -1], [-1, 1], [1, -1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]]);
            } else if (p.name === "king") {
                for (let di = -1; di <= 1; di++) {
                    for (let dj = -1; dj <= 1; dj++) {
                        if (di === 0 && dj === 0) continue;
                        const ni = i + di, nj = j + dj;
                        if (ni < 0 || ni >= 8 || nj < 0 || nj >= 8) continue;
                        const t = board[ni][nj];
                        if (!t || t.colour === enemy) {
                            pseudo.push({ fromI: i, fromJ: j, toI: ni, toJ: nj, captureVal: t ? (PIECE_VALUES[t.name] || 0) : 0 });
                        }
                    }
                }
                const homeRow = colour === "w" ? 7 : 0;
                if (i === homeRow && j === 4 && !isGridSquareAttacked(board, homeRow, 4, enemy)) {
                    const canK = colour === "w" ? state.castling.K : state.castling.k;
                    const canQ = colour === "w" ? state.castling.Q : state.castling.q;
                    if (canK && !board[homeRow][5] && !board[homeRow][6] &&
                        board[homeRow][7]?.name === "rook" && board[homeRow][7]?.colour === colour &&
                        !isGridSquareAttacked(board, homeRow, 5, enemy) &&
                        !isGridSquareAttacked(board, homeRow, 6, enemy)) {
                        pseudo.push({ fromI: homeRow, fromJ: 4, toI: homeRow, toJ: 6, isCastle: true, captureVal: 0 });
                    }
                    if (canQ && !board[homeRow][3] && !board[homeRow][2] && !board[homeRow][1] &&
                        board[homeRow][0]?.name === "rook" && board[homeRow][0]?.colour === colour &&
                        !isGridSquareAttacked(board, homeRow, 3, enemy) &&
                        !isGridSquareAttacked(board, homeRow, 2, enemy)) {
                        pseudo.push({ fromI: homeRow, fromJ: 4, toI: homeRow, toJ: 2, isCastle: true, captureVal: 0 });
                    }
                }
            }
        }
    }

    const legal = pseudo.filter(m => {
        const next = applySearchMove(state, m);
        const kingPos = findKing(next.board, colour);
        if (!kingPos) return true;
        return !isGridSquareAttacked(next.board, kingPos.i, kingPos.j, enemy);
    });

    legal.sort((a, b) => b.captureVal - a.captureVal);
    return legal;
}

function generateCaptureMoves(state: SearchState, colour: string): SearchMove[] {
    return generateSearchLegalMoves(state, colour).filter(m => m.captureVal > 0 || Boolean(m.promo));
}

function quiescenceSearch(
    state: SearchState,
    alpha: number,
    beta: number,
    isMaximizing: boolean,
    turnColour: string,
    enemyColour: string,
    qDepth: number
): number {
    const standPat = evaluateGrid(state.board);
    if (qDepth === 0) return standPat;

    if (isMaximizing) {
        if (standPat >= beta) return beta;
        if (standPat > alpha) alpha = standPat;
        const captures = generateCaptureMoves(state, turnColour);
        for (const move of captures) {
            const nextState = applySearchMove(state, move);
            const score = quiescenceSearch(nextState, alpha, beta, false, enemyColour, turnColour, qDepth - 1);
            if (score >= beta) return beta;
            if (score > alpha) alpha = score;
        }
        return alpha;
    }

    if (standPat <= alpha) return alpha;
    if (standPat < beta) beta = standPat;
    const captures = generateCaptureMoves(state, turnColour);
    for (const move of captures) {
        const nextState = applySearchMove(state, move);
        const score = quiescenceSearch(nextState, alpha, beta, true, enemyColour, turnColour, qDepth - 1);
        if (score <= alpha) return alpha;
        if (score < beta) beta = score;
    }
    return beta;
}

export function alphaBetaSearch(
    state: SearchState,
    depth: number,
    alpha: number,
    beta: number,
    isMaximizing: boolean,
    turnColour: string,
    enemyColour: string
): number {
    if (depth === 0) {
        return quiescenceSearch(state, alpha, beta, isMaximizing, turnColour, enemyColour, 3);
    }

    const legalMoves = generateSearchLegalMoves(state, turnColour);
    if (legalMoves.length === 0) {
        const kingPos = findKing(state.board, turnColour);
        if (kingPos && isGridSquareAttacked(state.board, kingPos.i, kingPos.j, enemyColour)) {
            return isMaximizing ? -15000 - depth : 15000 + depth;
        }
        return 0;
    }

    if (isMaximizing) {
        let maxEval = -Infinity;
        for (const move of legalMoves) {
            const nextState = applySearchMove(state, move);
            const evaluation = alphaBetaSearch(nextState, depth - 1, alpha, beta, false, enemyColour, turnColour);
            maxEval = Math.max(maxEval, evaluation);
            alpha = Math.max(alpha, evaluation);
            if (beta <= alpha) break;
        }
        return maxEval;
    }

    let minEval = Infinity;
    for (const move of legalMoves) {
        const nextState = applySearchMove(state, move);
        const evaluation = alphaBetaSearch(nextState, depth - 1, alpha, beta, true, enemyColour, turnColour);
        minEval = Math.min(minEval, evaluation);
        beta = Math.min(beta, evaluation);
        if (beta <= alpha) break;
    }
    return minEval;
}
