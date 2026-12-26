

import { ChessGame } from '../core/chess_game.js';
import { Piece } from "../core/piece.js";

export class EmptyPiece extends Piece {

    constructor(game: ChessGame, i:number, j:number) {
        super(game, "x", "empty", i, j);
    }

    override moveOptions(i: number, j: number): void {

        return;
    }
}