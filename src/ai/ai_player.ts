import { Piece } from "../core/piece.js";
import { ChessGame } from "../core/chess_game.js";
import { BoardPosition } from "../core/board_position.js";
import { generateAlgebraicNotation } from "../core/notation.js";
import { EmptyPiece } from "../pieces/empty_piece.js";
import { getBookMove } from "./opening_book.js";
import { maiaEngine } from "./maia_engine.js";
import { BotProfile, BOT_PROFILES, getBotProfile } from "./bot_profiles.js";
import { PIECE_VALUES, evaluateBoard, isSquareAttacked } from "./evaluation.js";
import { buildSearchState, applySearchMove, alphaBetaSearch } from "./search_engine.js";

export { BotProfile, BOT_PROFILES, PIECE_VALUES };

export interface MoveOption {
    piece: Piece;
    destination: BoardPosition;
    uci?: string;
}

export class AIPlayer {
    public static getProfile(key: string): BotProfile {
        return getBotProfile(key);
    }

    public static isSquareAttacked(boardState: Piece[][], targetI: number, targetJ: number, byColour: string): boolean {
        return isSquareAttacked(boardState, targetI, targetJ, byColour);
    }

    public static evaluateBoard(boardState: Piece[][]): number {
        return evaluateBoard(boardState);
    }

    public static getAllLegalMoves(game: ChessGame, colour: string): MoveOption[] {
        const moves: MoveOption[] = [];
        const pieces = game.getPieces();

        for (let p = 0; p < pieces.length; p++) {
            const piece = pieces[p];
            if (piece instanceof EmptyPiece || piece.colour !== colour) continue;

            for (let m = 0; m < piece.possibleMoves.length; m++) {
                moves.push({ piece, destination: piece.possibleMoves[m] });
            }
        }

        moves.sort((a, b) => {
            const targetA = game.boardState[a.destination.i][a.destination.j];
            const targetB = game.boardState[b.destination.i][b.destination.j];
            const valA = targetA instanceof EmptyPiece ? 0 : (PIECE_VALUES[targetA.name] || 0);
            const valB = targetB instanceof EmptyPiece ? 0 : (PIECE_VALUES[targetB.name] || 0);
            return valB - valA;
        });

        return moves;
    }

    public static tryBookMove(game: ChessGame, colour: string, maxBookPlies: number): MoveOption | null {
        if (!game.moveHistory || game.moveHistory.length >= maxBookPlies) return null;

        const bookSan = getBookMove(game.moveHistory);
        if (!bookSan) return null;

        const pieces = game.getPieces();
        for (const piece of pieces) {
            if (piece.colour !== colour || piece instanceof EmptyPiece) continue;
            for (const dest of piece.possibleMoves) {
                const isCapture = !(game.boardState[dest.i][dest.j] instanceof EmptyPiece) ||
                                  (piece.name === "pawn" && piece.j !== dest.j);
                const isCastleKingside = piece.name === "king" && (dest.j - piece.j === 2);
                const isCastleQueenside = piece.name === "king" && (piece.j - dest.j === 2);

                const san = generateAlgebraicNotation({
                    piece,
                    from: { i: piece.i, j: piece.j },
                    to: dest,
                    isCapture,
                    isCheck: false,
                    isCheckmate: false,
                    isCastleKingside,
                    isCastleQueenside
                });

                const cleanSan = san.replace(/[+#=?!]/g, "").trim();
                const targetSan = bookSan.replace(/[+#=?!]/g, "").trim();

                if (cleanSan === targetSan) {
                    return { piece, destination: dest };
                }
            }
        }

        return null;
    }

    public static findBestMove(game: ChessGame, aiColour: string, botKey = "bot_1600", skipBookAndBlunder = false): MoveOption | null {
        const legalMoves = this.getAllLegalMoves(game, aiColour);
        if (legalMoves.length === 0) return null;

        const profile = this.getProfile(botKey);

        if (!skipBookAndBlunder) {
            if (profile.bookDepth > 0) {
                const bookMove = this.tryBookMove(game, aiColour, profile.bookDepth);
                if (bookMove) return bookMove;
            }
            if (profile.blunderRate > 0 && Math.random() < profile.blunderRate) {
                return legalMoves[Math.floor(Math.random() * legalMoves.length)];
            }
        }

        const isWhite = aiColour === "w";
        const enemyColour = isWhite ? "b" : "w";

        if (profile.depth <= 1) {
            let bestMove = legalMoves[0];
            let bestScore = -Infinity;

            for (const move of legalMoves) {
                const target = game.boardState[move.destination.i][move.destination.j];
                const captureVal = target instanceof EmptyPiece ? 0 : (PIECE_VALUES[target.name] || 0);
                const noise = profile.noise > 0 ? (Math.random() * (profile.noise * 2) - profile.noise) : 0;
                const score = captureVal + noise;
                if (score > bestScore) {
                    bestScore = score;
                    bestMove = move;
                }
            }
            return bestMove;
        }

        const rootState = buildSearchState(game);
        const searchDepth = profile.depth >= 6 ? 3 : Math.max(1, Math.min(2, profile.depth - 1));
        let alpha = -Infinity;
        let beta = Infinity;
        let bestMove = legalMoves[0];
        let bestEval = isWhite ? -Infinity : Infinity;

        for (const move of legalMoves) {
            const sI = move.piece.i, sJ = move.piece.j;
            const dI = move.destination.i, dJ = move.destination.j;
            const isPawnPromo = move.piece.name === "pawn" && (dI === 0 || dI === 7);
            const isEp = move.piece.name === "pawn" && sJ !== dJ && (game.boardState[dI][dJ] instanceof EmptyPiece);
            const isCastle = move.piece.name === "king" && Math.abs(dJ - sJ) === 2;

            const nextState = applySearchMove(rootState, {
                fromI: sI,
                fromJ: sJ,
                toI: dI,
                toJ: dJ,
                promo: isPawnPromo ? "queen" : undefined,
                isEp,
                isCastle
            });

            let evalScore = alphaBetaSearch(nextState, searchDepth, alpha, beta, !isWhite, enemyColour, aiColour);
            if (profile.noise > 0) {
                const jitter = Math.random() * (profile.noise * 2) - profile.noise;
                evalScore += isWhite ? jitter : -jitter;
            }

            if (isWhite) {
                if (evalScore > bestEval) {
                    bestEval = evalScore;
                    bestMove = move;
                }
                alpha = Math.max(alpha, evalScore);
            } else {
                if (evalScore < bestEval) {
                    bestEval = evalScore;
                    bestMove = move;
                }
                beta = Math.min(beta, evalScore);
            }
        }

        if (bestMove.piece.name === "pawn" && (bestMove.destination.i === 0 || bestMove.destination.i === 7)) {
            const from = String.fromCharCode(97 + bestMove.piece.j) + (8 - bestMove.piece.i);
            const to = String.fromCharCode(97 + bestMove.destination.j) + (8 - bestMove.destination.i);
            return { ...bestMove, uci: from + to + "q" };
        }

        return bestMove;
    }

    public static async findBestMoveAsync(game: ChessGame, aiColour: string, botKey = "bot_1600", forceDeterministic = false): Promise<MoveOption | null> {
        const legalMoves = this.getAllLegalMoves(game, aiColour);
        if (legalMoves.length === 0) return null;

        const profile = this.getProfile(botKey);

        if (!forceDeterministic) {
            if (profile.bookDepth > 0) {
                const bookMove = this.tryBookMove(game, aiColour, profile.bookDepth);
                if (bookMove) return bookMove;
            }
            if (profile.blunderRate > 0 && Math.random() < profile.blunderRate) {
                return legalMoves[Math.floor(Math.random() * legalMoves.length)];
            }
        }

        const temp = forceDeterministic ? 0.01 : (profile.temperature !== undefined ? profile.temperature : 0.2);
        try {
            const maiaMove = await maiaEngine.predictMove(
                game,
                profile.maiaModel || "1500",
                temp,
                {
                    stockfishMoveTimeMs: profile.stockfishMoveTimeMs,
                    stockfishSkillLevel: profile.stockfishSkillLevel,
                    stockfishContempt: profile.stockfishContempt
                }
            );
            if (maiaMove && maiaMove.piece && maiaMove.destination) {
                return maiaMove;
            }
        } catch (err) {
            console.warn("Maia engine fallback to local search:", err);
        }
        return this.findBestMove(game, aiColour, botKey, true);
    }

    public static async analyzePosition(game: ChessGame, moveTimeMs = 1800) {
        const sfAnalysis = await maiaEngine.analyzeWithStockfish(game, moveTimeMs, 20, 0);
        if (sfAnalysis && sfAnalysis.move) return sfAnalysis;

        const fallbackMove = this.findBestMove(game, game.getTurnPlayer(), "bot_3000", true);
        return {
            move: fallbackMove,
            scoreCp: this.evaluateBoard(game.boardState),
            mateIn: null,
            depth: 2,
            pv: fallbackMove?.uci ? [fallbackMove.uci] : [],
            source: "fallback" as const
        };
    }
}
