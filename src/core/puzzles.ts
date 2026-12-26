export interface ChessPuzzle {
    id: string;
    title: string;
    theme: string;
    difficulty: "Easy" | "Medium" | "Hard";
    fen: string;
    /** Winning move sequence in UCI format (player moves at even indices 0, 2, ...). */
    solution: string[];
    hint: string;
}

export interface BoardPreset {
    id: string;
    name: string;
    category: "Opening" | "Endgame" | "Tactics";
    fen: string;
}

export const CHESS_PUZZLES: ChessPuzzle[] = [
    {
        id: "back-rank-1",
        title: "Back Rank Strike",
        theme: "Mate in 1",
        difficulty: "Easy",
        fen: "6k1/5ppp/8/8/8/8/R7/6K1 w - - 0 1",
        solution: ["a2a8"],
        hint: "Black's king is trapped behind its own pawns."
    },
    {
        id: "scholars-mate",
        title: "Weak f7 Square",
        theme: "Mate in 1",
        difficulty: "Easy",
        fen: "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4",
        solution: ["h5f7"],
        hint: "The bishop on c4 supports a decisive queen attack."
    },
    {
        id: "arabian-mate",
        title: "Arabian Finish",
        theme: "Mate in 1",
        difficulty: "Easy",
        fen: "7k/R7/5N2/8/8/8/8/6K1 w - - 0 1",
        solution: ["a7h7"],
        hint: "The knight guards h7 and cuts off Black's escape square."
    },
    {
        id: "ladder-mate",
        title: "Two Rook Finish",
        theme: "Mate in 1",
        difficulty: "Easy",
        fen: "3k4/R7/8/8/8/8/1R6/6K1 w - - 0 1",
        solution: ["b2b8"],
        hint: "One rook guards the 7th rank; send the other to the 8th."
    },
    {
        id: "queen-mate-black",
        title: "Black Queen Strike",
        theme: "Mate in 1",
        difficulty: "Easy",
        fen: "6k1/5ppp/8/8/8/3q4/5PPP/6K1 b - - 0 1",
        solution: ["d3d1"],
        hint: "White's back rank is completely undefended."
    },
    {
        id: "fools-mate-black",
        title: "Fastest Checkmate",
        theme: "Mate in 1",
        difficulty: "Easy",
        fen: "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2",
        solution: ["d8h4"],
        hint: "White opened the diagonal straight to the king."
    },
    {
        id: "opera-mate",
        title: "Opera Mate",
        theme: "Mate in 1",
        difficulty: "Medium",
        fen: "4k3/5p2/8/6B1/8/8/8/3R2K1 w - - 0 1",
        solution: ["d1d8"],
        hint: "Your bishop on g5 defends the d8 square from afar."
    },
    {
        id: "dovetail-mate",
        title: "Kiss of Death",
        theme: "Mate in 1",
        difficulty: "Easy",
        fen: "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1",
        solution: ["f7g7"],
        hint: "Your king supports the queen right beside Black's king."
    },
    {
        id: "smothered-mate",
        title: "Smothered Mate",
        theme: "Mate in 1",
        difficulty: "Medium",
        fen: "6rk/6pp/7N/8/8/8/8/6K1 w - - 0 1",
        solution: ["h6f7"],
        hint: "Black's king is completely boxed in by its own rook and pawns."
    },
    {
        id: "back-rank-decoy-2",
        title: "Back Rank Decoy",
        theme: "Mate in 2",
        difficulty: "Hard",
        fen: "3r2k1/5ppp/8/8/8/8/4R3/4R1K1 w - - 0 1",
        solution: ["e2e8", "d8e8", "e1e8"],
        hint: "Deflect the defending rook with a sacrifice on e8."
    },
    {
        id: "knight-fork-queen",
        title: "Knight Fork",
        theme: "Win Queen",
        difficulty: "Medium",
        fen: "4k3/4p3/8/3q4/8/2N5/4P3/6K1 w - - 0 1",
        solution: ["c3d5"],
        hint: "Capture the undefended queen with your knight."
    },
    {
        id: "promote-win",
        title: "Coronation Strike",
        theme: "Promotion",
        difficulty: "Medium",
        fen: "7k/P5pp/8/8/8/8/8/4R1K1 w - - 0 1",
        solution: ["a7a8q"],
        hint: "Promote the passed a-pawn to force immediate mate or huge advantage."
    }
];

export const BOARD_PRESETS: BoardPreset[] = [
    {
        id: "standard",
        name: "Standard Starting Position",
        category: "Opening",
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
        id: "sicilian_dragon",
        name: "Sicilian Defense (Dragon)",
        category: "Opening",
        fen: "rnbqkb1r/pp2pp1p/3p1np1/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6"
    },
    {
        id: "queens_gambit",
        name: "Queen's Gambit Declined",
        category: "Opening",
        fen: "rnbqkb1r/ppp2ppp/4pn2/3p4/2PP4/2N5/PP2PPPP/R1BQKBNR w KQkq - 2 4"
    },
    {
        id: "italian_game",
        name: "Italian Game (Giuoco Piano)",
        category: "Opening",
        fen: "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4"
    },
    {
        id: "lucena",
        name: "Lucena Position (Win)",
        category: "Endgame",
        fen: "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1"
    },
    {
        id: "philidor",
        name: "Philidor Position (Draw)",
        category: "Endgame",
        fen: "8/8/4k3/8/4P3/4K3/r7/5R2 b - - 0 1"
    },
    {
        id: "pawn_race",
        name: "King & Pawn Race",
        category: "Endgame",
        fen: "8/p7/8/8/8/8/7P/K6k w - - 0 1"
    },
    {
        id: "queen_vs_rook",
        name: "Queen vs Rook Endgame",
        category: "Endgame",
        fen: "4k3/8/4r3/8/8/4Q3/8/4K3 w - - 0 1"
    },
    {
        id: "no_queens",
        name: "Queenless Middlegame",
        category: "Tactics",
        fen: "rnb1kbnr/ppp2ppp/4p3/3p4/3PP3/2N5/PPP2PPP/R1B1KBNR w KQkq - 0 4"
    },
    {
        id: "knight_outpost",
        name: "Double Check Practice",
        category: "Tactics",
        fen: "4k3/8/8/3N4/8/8/4R3/4K3 w - - 0 1"
    }
];
