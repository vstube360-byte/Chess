import { GameSnapshot } from "../core/chess_game.js";

export type GameMode = "pass_and_play" | "vs_bot_white" | "vs_bot_black" | "bot_vs_bot" | "lan_multiplayer" | "freeform";
export type MoveQuality = "best" | "good" | "inaccuracy" | "mistake" | "blunder";

export interface MoveQualityRecord {
    move: string;
    quality: MoveQuality;
}

export interface BotRecord {
    wins: number;
    losses: number;
    draws: number;
}

export interface BotStatsMap {
    [botKey: string]: BotRecord;
}

export interface PuzzleProgress {
    solvedIds: string[];
    streak: number;
    bestStreak: number;
    rating: number;
}

export interface AutoSavePayload {
    snapshot: GameSnapshot;
    undoStack?: GameSnapshot[];
    redoStack?: GameSnapshot[];
    moveQualities?: MoveQualityRecord[];
    gameMode?: GameMode;
    aiDifficulty?: string;
    whiteBotDifficulty?: string;
    blackBotDifficulty?: string;
    initialSeconds?: number;
    incrementSeconds?: number;
    isFlipped?: boolean;
    tableMode?: boolean;
    autoFlip?: boolean;
    dualBoardMode?: boolean;
}

const THEME_STORAGE_KEY = "chess_board_theme";
const AUTOSAVE_STORAGE_KEY = "chess_autosave";
const BOT_STATS_KEY = "chess_bot_stats_v1";
const PUZZLE_PROGRESS_KEY = "chess_puzzle_progress_v1";

export function loadSavedTheme(): string {
    try {
        return localStorage.getItem(THEME_STORAGE_KEY) || "wood";
    } catch {
        return "wood";
    }
}

export function saveTheme(theme: string): void {
    try {
        localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
        // Ignore storage errors in private browsing mode
    }
}

export function loadAutoSave(): AutoSavePayload | null {
    try {
        const saved = localStorage.getItem(AUTOSAVE_STORAGE_KEY);
        if (!saved) return null;
        return JSON.parse(saved) as AutoSavePayload;
    } catch (e) {
        console.warn("Could not restore autosaved game:", e);
        return null;
    }
}

export function saveAutoSave(payload: AutoSavePayload): void {
    try {
        localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
        // LocalStorage might be disabled or full in private mode
    }
}

export function clearAutoSave(): void {
    try {
        localStorage.removeItem(AUTOSAVE_STORAGE_KEY);
    } catch {
        // Ignore storage errors
    }
}

export function loadBotStats(): BotStatsMap {
    try {
        const raw = localStorage.getItem(BOT_STATS_KEY);
        return raw ? (JSON.parse(raw) as BotStatsMap) : {};
    } catch {
        return {};
    }
}

export function recordBotResult(botKey: string, outcome: "win" | "loss" | "draw"): BotStatsMap {
    const stats = loadBotStats();
    const rec = stats[botKey] || { wins: 0, losses: 0, draws: 0 };
    if (outcome === "win") rec.wins += 1;
    else if (outcome === "loss") rec.losses += 1;
    else rec.draws += 1;
    stats[botKey] = rec;
    try {
        localStorage.setItem(BOT_STATS_KEY, JSON.stringify(stats));
    } catch {
        // Ignore storage errors
    }
    return stats;
}

export function resetBotStats(): void {
    try {
        localStorage.removeItem(BOT_STATS_KEY);
    } catch {
        // Ignore storage errors
    }
}

export function loadPuzzleProgress(): PuzzleProgress {
    try {
        const raw = localStorage.getItem(PUZZLE_PROGRESS_KEY);
        if (!raw) return { solvedIds: [], streak: 0, bestStreak: 0, rating: 1200 };
        const parsed = JSON.parse(raw) as Partial<PuzzleProgress>;
        return {
            solvedIds: Array.isArray(parsed.solvedIds) ? parsed.solvedIds : [],
            streak: typeof parsed.streak === "number" ? parsed.streak : 0,
            bestStreak: typeof parsed.bestStreak === "number" ? parsed.bestStreak : 0,
            rating: typeof parsed.rating === "number" ? parsed.rating : 1200
        };
    } catch {
        return { solvedIds: [], streak: 0, bestStreak: 0, rating: 1200 };
    }
}

export function savePuzzleProgress(progress: PuzzleProgress): void {
    try {
        localStorage.setItem(PUZZLE_PROGRESS_KEY, JSON.stringify(progress));
    } catch {
        // Ignore storage errors
    }
}
