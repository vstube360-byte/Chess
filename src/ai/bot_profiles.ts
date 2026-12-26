export interface BotProfile {
    name: string;
    elo: number;
    category: "maia" | "stockfish";
    maiaModel?: string;
    temperature?: number;
    stockfishSkillLevel?: number;
    stockfishMoveTimeMs?: number;
    stockfishContempt?: number;
    depth: number;
    blunderRate: number;
    noise: number;
    bookDepth: number;
    minDelay: number;
    maxDelay: number;
}

// 14 Calibrated Maia Neural Net & Stockfish Engine Bot Profiles (100% Local ONNX/WASM/JS)
export const BOT_PROFILES: Record<string, BotProfile> = {
    bot_400:  { name: "Maia 1100 (Casual)",  elo: 800,  category: "maia",      maiaModel: "1100",      temperature: 1.50, depth: 1, blunderRate: 0.35, noise: 60, bookDepth: 0,  minDelay: 450,  maxDelay: 850  },
    bot_700:  { name: "Maia 1100 (Relaxed)", elo: 1000, category: "maia",      maiaModel: "1100",      temperature: 0.75, depth: 2, blunderRate: 0.15, noise: 30, bookDepth: 1,  minDelay: 500,  maxDelay: 900  },
    bot_1000: { name: "Maia 1100",           elo: 1100, category: "maia",      maiaModel: "1100",      temperature: 0.20, depth: 2, blunderRate: 0.08, noise: 18, bookDepth: 2,  minDelay: 550,  maxDelay: 1000 },
    bot_1300: { name: "Maia 1300",           elo: 1300, category: "maia",      maiaModel: "1300",      temperature: 0.20, depth: 2, blunderRate: 0.05, noise: 10, bookDepth: 4,  minDelay: 600,  maxDelay: 1100 },
    bot_1600: { name: "Maia 1500",           elo: 1500, category: "maia",      maiaModel: "1500",      temperature: 0.20, depth: 3, blunderRate: 0.02, noise: 5,  bookDepth: 6,  minDelay: 650,  maxDelay: 1150 },
    bot_1900: { name: "Maia 1700",           elo: 1700, category: "maia",      maiaModel: "1700",      temperature: 0.18, depth: 3, blunderRate: 0.01, noise: 2,  bookDepth: 8,  minDelay: 700,  maxDelay: 1200 },
    bot_2200: { name: "Maia 1900",           elo: 1900, category: "maia",      maiaModel: "1900",      temperature: 0.15, depth: 4, blunderRate: 0.00, noise: 1,  bookDepth: 10, minDelay: 750,  maxDelay: 1300 },
    bot_2500: { name: "Maia 1900 (Sharp)",   elo: 2100, category: "maia",      maiaModel: "1900",      temperature: 0.01, depth: 4, blunderRate: 0.00, noise: 0,  bookDepth: 12, minDelay: 800,  maxDelay: 1400 },
    bot_2400: { name: "Stockfish Club",      elo: 2300, category: "stockfish", maiaModel: "stockfish", temperature: 0.01, stockfishSkillLevel: 10, stockfishMoveTimeMs: 350,  stockfishContempt: 10, depth: 4, blunderRate: 0.00, noise: 0, bookDepth: 10, minDelay: 500, maxDelay: 900  },
    bot_2800: { name: "Stockfish Master",    elo: 2600, category: "stockfish", maiaModel: "stockfish", temperature: 0.01, stockfishSkillLevel: 14, stockfishMoveTimeMs: 600,  stockfishContempt: 18, depth: 4, blunderRate: 0.00, noise: 0, bookDepth: 14, minDelay: 550, maxDelay: 1000 },
    bot_3000: { name: "Stockfish 3000",      elo: 3000, category: "stockfish", maiaModel: "stockfish", temperature: 0.01, stockfishSkillLevel: 20, stockfishMoveTimeMs: 1000, stockfishContempt: 20, depth: 5, blunderRate: 0.00, noise: 0, bookDepth: 16, minDelay: 600, maxDelay: 1000 },
    bot_3150: { name: "Stockfish GM",        elo: 3150, category: "stockfish", maiaModel: "stockfish", temperature: 0.01, stockfishSkillLevel: 20, stockfishMoveTimeMs: 1800, stockfishContempt: 28, depth: 5, blunderRate: 0.00, noise: 0, bookDepth: 18, minDelay: 600, maxDelay: 1100 },
    bot_3350: { name: "Stockfish Apex",      elo: 3350, category: "stockfish", maiaModel: "stockfish", temperature: 0.01, stockfishSkillLevel: 20, stockfishMoveTimeMs: 3000, stockfishContempt: 38, depth: 5, blunderRate: 0.00, noise: 0, bookDepth: 20, minDelay: 650, maxDelay: 1100 },
    bot_3500: { name: "Stockfish Titan",     elo: 3500, category: "stockfish", maiaModel: "stockfish", temperature: 0.01, stockfishSkillLevel: 20, stockfishMoveTimeMs: 5000, stockfishContempt: 50, depth: 6, blunderRate: 0.00, noise: 0, bookDepth: 22, minDelay: 700, maxDelay: 1200 }
};

export function getBotProfile(key: string): BotProfile {
    if (BOT_PROFILES[key]) return BOT_PROFILES[key];
    if (key === "easy") return BOT_PROFILES.bot_700;
    if (key === "medium") return BOT_PROFILES.bot_1600;
    if (key === "hard") return BOT_PROFILES.bot_2500;
    if (key === "extreme") return BOT_PROFILES.bot_3500;
    return BOT_PROFILES.bot_1600;
}
