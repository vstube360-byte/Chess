export interface BotProfile {
    name: string;
    elo: number;
    maiaModel?: string;
    temperature?: number;
    stockfishSkillLevel?: number;
    stockfishMoveTimeMs?: number;
    depth: number;
    blunderRate: number;
    noise: number;
    bookDepth: number;
    minDelay: number;
    maxDelay: number;
}

// 10 Calibrated Maia Chess & Stockfish Bot Profiles (100% Downloaded Local ONNX/WASM)
export const BOT_PROFILES: Record<string, BotProfile> = {
    bot_400:  { name: "Maia 1100 (Casual)", elo: 800,  maiaModel: "1100", temperature: 1.50, depth: 1, blunderRate: 0.35, noise: 60, bookDepth: 0,  minDelay: 600,  maxDelay: 1000 },
    bot_700:  { name: "Maia 1100 (Relaxed)", elo: 1000, maiaModel: "1100", temperature: 0.75, depth: 2, blunderRate: 0.15, noise: 30, bookDepth: 1,  minDelay: 700,  maxDelay: 1100 },
    bot_1000: { name: "Maia 1100", elo: 1100, maiaModel: "1100", temperature: 0.20, depth: 2, blunderRate: 0.08, noise: 18, bookDepth: 2,  minDelay: 800,  maxDelay: 1300 },
    bot_1300: { name: "Maia 1300", elo: 1300, maiaModel: "1300", temperature: 0.20, depth: 2, blunderRate: 0.05, noise: 10, bookDepth: 4,  minDelay: 900,  maxDelay: 1400 },
    bot_1600: { name: "Maia 1500", elo: 1500, maiaModel: "1500", temperature: 0.20, depth: 3, blunderRate: 0.02, noise: 5,  bookDepth: 6,  minDelay: 1000, maxDelay: 1600 },
    bot_1900: { name: "Maia 1700", elo: 1700, maiaModel: "1700", temperature: 0.18, depth: 3, blunderRate: 0.01, noise: 2,  bookDepth: 8,  minDelay: 1100, maxDelay: 1700 },
    bot_2200: { name: "Maia 1900", elo: 1900, maiaModel: "1900", temperature: 0.15, depth: 4, blunderRate: 0.00, noise: 1,  bookDepth: 10, minDelay: 1200, maxDelay: 1800 },
    bot_2500: { name: "Maia 1900 (Sharp)", elo: 2100, maiaModel: "1900", temperature: 0.01, depth: 4, blunderRate: 0.00, noise: 0,  bookDepth: 12, minDelay: 1300, maxDelay: 2000 },
    bot_2800: { name: "Stockfish Master", elo: 2600, maiaModel: "stockfish", temperature: 0.01, stockfishSkillLevel: 14, stockfishMoveTimeMs: 500, depth: 4, blunderRate: 0.00, noise: 0,  bookDepth: 14, minDelay: 1400, maxDelay: 2100 },
    bot_3000: { name: "Stockfish 3000", elo: 3000, maiaModel: "stockfish", temperature: 0.01, stockfishSkillLevel: 20, stockfishMoveTimeMs: 1000, depth: 5, blunderRate: 0.00, noise: 0,  bookDepth: 16, minDelay: 1500, maxDelay: 2200 }
};

export function getBotProfile(key: string): BotProfile {
    if (BOT_PROFILES[key]) return BOT_PROFILES[key];
    if (key === "easy") return BOT_PROFILES.bot_700;
    if (key === "medium") return BOT_PROFILES.bot_1600;
    if (key === "hard") return BOT_PROFILES.bot_2500;
    return BOT_PROFILES.bot_1600;
}
