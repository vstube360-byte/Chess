const THEME_STORAGE_KEY = "chess_board_theme";
const AUTOSAVE_STORAGE_KEY = "chess_autosave";
const BOT_STATS_KEY = "chess_bot_stats_v1";
const PUZZLE_PROGRESS_KEY = "chess_puzzle_progress_v1";
export function loadSavedTheme() {
    try {
        return localStorage.getItem(THEME_STORAGE_KEY) || "wood";
    }
    catch {
        return "wood";
    }
}
export function saveTheme(theme) {
    try {
        localStorage.setItem(THEME_STORAGE_KEY, theme);
    }
    catch {
        // Ignore storage errors in private browsing mode
    }
}
export function loadAutoSave() {
    try {
        const saved = localStorage.getItem(AUTOSAVE_STORAGE_KEY);
        if (!saved)
            return null;
        return JSON.parse(saved);
    }
    catch (e) {
        console.warn("Could not restore autosaved game:", e);
        return null;
    }
}
export function saveAutoSave(payload) {
    try {
        localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(payload));
    }
    catch {
        // LocalStorage might be disabled or full in private mode
    }
}
export function clearAutoSave() {
    try {
        localStorage.removeItem(AUTOSAVE_STORAGE_KEY);
    }
    catch {
        // Ignore storage errors
    }
}
export function loadBotStats() {
    try {
        const raw = localStorage.getItem(BOT_STATS_KEY);
        return raw ? JSON.parse(raw) : {};
    }
    catch {
        return {};
    }
}
export function recordBotResult(botKey, outcome) {
    const stats = loadBotStats();
    const rec = stats[botKey] || { wins: 0, losses: 0, draws: 0 };
    if (outcome === "win")
        rec.wins += 1;
    else if (outcome === "loss")
        rec.losses += 1;
    else
        rec.draws += 1;
    stats[botKey] = rec;
    try {
        localStorage.setItem(BOT_STATS_KEY, JSON.stringify(stats));
    }
    catch {
        // Ignore storage errors
    }
    return stats;
}
export function resetBotStats() {
    try {
        localStorage.removeItem(BOT_STATS_KEY);
    }
    catch {
        // Ignore storage errors
    }
}
export function loadPuzzleProgress() {
    try {
        const raw = localStorage.getItem(PUZZLE_PROGRESS_KEY);
        if (!raw)
            return { solvedIds: [], streak: 0, bestStreak: 0, rating: 1200 };
        const parsed = JSON.parse(raw);
        return {
            solvedIds: Array.isArray(parsed.solvedIds) ? parsed.solvedIds : [],
            streak: typeof parsed.streak === "number" ? parsed.streak : 0,
            bestStreak: typeof parsed.bestStreak === "number" ? parsed.bestStreak : 0,
            rating: typeof parsed.rating === "number" ? parsed.rating : 1200
        };
    }
    catch {
        return { solvedIds: [], streak: 0, bestStreak: 0, rating: 1200 };
    }
}
export function savePuzzleProgress(progress) {
    try {
        localStorage.setItem(PUZZLE_PROGRESS_KEY, JSON.stringify(progress));
    }
    catch {
        // Ignore storage errors
    }
}
