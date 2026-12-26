import { GameSnapshot } from "../core/chess_game.js";

export type GameMode = "pass_and_play" | "vs_bot_white" | "vs_bot_black" | "freeform";
export type MoveQuality = "best" | "good" | "inaccuracy" | "mistake" | "blunder";

export interface MoveQualityRecord {
    move: string;
    quality: MoveQuality;
}

export interface AutoSavePayload {
    snapshot: GameSnapshot;
    undoStack?: GameSnapshot[];
    redoStack?: GameSnapshot[];
    moveQualities?: MoveQualityRecord[];
    gameMode?: GameMode;
    aiDifficulty?: string;
    initialSeconds?: number;
    isFlipped?: boolean;
    tableMode?: boolean;
    autoFlip?: boolean;
    dualBoardMode?: boolean;
}

const THEME_STORAGE_KEY = "chess_board_theme";
const AUTOSAVE_STORAGE_KEY = "chess_autosave";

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
