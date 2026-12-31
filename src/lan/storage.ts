import { generatePeerId } from "./codec.js";
import type { LanHistoryMessage, LanPeerProfile, LanSavedPairing } from "./types.js";

const PROFILE_KEY = "lanbridge_profile_v1";
const PAIRINGS_KEY = "lanbridge_pairings_v1";
const HISTORY_KEY = "lanbridge_history_v1";

export const MAX_DIGEST_UIDS = 200;
export const MAX_PATCH_MESSAGES = 80;
const MAX_STORED_HISTORY = 240;

export function loadLocalPeerProfile(): LanPeerProfile {
    try {
        const raw = localStorage.getItem(PROFILE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<LanPeerProfile>;
            if (typeof parsed.peerId === "string" && parsed.peerId.length >= 4) {
                return {
                    peerId: parsed.peerId,
                    displayName: typeof parsed.displayName === "string" && parsed.displayName.trim()
                        ? parsed.displayName.trim().slice(0, 28)
                        : defaultDeviceName(),
                    appVersion: "chess-lan-1",
                    ts: Date.now(),
                };
            }
        }
    } catch {
        // Ignore storage errors
    }

    const profile: LanPeerProfile = {
        peerId: generatePeerId(),
        displayName: defaultDeviceName(),
        appVersion: "chess-lan-1",
        ts: Date.now(),
    };
    saveLocalPeerProfile(profile);
    return profile;
}

function defaultDeviceName(): string {
    const suffix = Math.floor(100 + Math.random() * 900);
    return `Player ${suffix}`;
}

export function saveLocalPeerProfile(profile: LanPeerProfile): void {
    try {
        localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    } catch {
        // Ignore storage errors
    }
}

export function loadSavedPairings(): LanSavedPairing[] {
    try {
        const raw = localStorage.getItem(PAIRINGS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((p): p is LanSavedPairing =>
            Boolean(p) &&
            typeof p.peerId === "string" &&
            typeof p.pairKey === "string" &&
            /^[a-f0-9]{36}$/i.test(p.pairKey)
        );
    } catch {
        return [];
    }
}

export function upsertSavedPairing(entry: {
    peerId: string;
    displayName: string;
    pairKey: string;
}): LanSavedPairing[] {
    const list = loadSavedPairings();
    const now = Date.now();
    const existingIdx = list.findIndex((item) => item.peerId === entry.peerId);
    if (existingIdx >= 0) {
        list[existingIdx] = {
            ...list[existingIdx],
            displayName: entry.displayName || list[existingIdx].displayName,
            pairKey: entry.pairKey.toLowerCase(),
            lastSeen: now,
        };
    } else {
        list.unshift({
            peerId: entry.peerId,
            displayName: entry.displayName || entry.peerId,
            pairKey: entry.pairKey.toLowerCase(),
            createdAt: now,
            lastSeen: now,
        });
    }
    const bounded = list.slice(0, 32);
    try {
        localStorage.setItem(PAIRINGS_KEY, JSON.stringify(bounded));
    } catch {
        // Ignore storage errors
    }
    return bounded;
}

export function removeSavedPairing(peerId: string): LanSavedPairing[] {
    const filtered = loadSavedPairings().filter((item) => item.peerId !== peerId);
    try {
        localStorage.setItem(PAIRINGS_KEY, JSON.stringify(filtered));
    } catch {
        // Ignore storage errors
    }
    return filtered;
}

export class LanHistoryStore {
    private byUid = new Map<string, LanHistoryMessage>();
    private orderedUids: string[] = [];

    constructor() {
        this.load();
    }

    private load(): void {
        try {
            const raw = localStorage.getItem(HISTORY_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw) as unknown;
            if (!Array.isArray(parsed)) return;
            for (const item of parsed) {
                if (item && typeof item.uid === "string" && !this.byUid.has(item.uid)) {
                    this.byUid.set(item.uid, item as LanHistoryMessage);
                    this.orderedUids.push(item.uid);
                }
            }
        } catch {
            // Ignore malformed storage
        }
    }

    private persist(): void {
        try {
            const items = this.orderedUids
                .slice(-MAX_STORED_HISTORY)
                .map((uid) => this.byUid.get(uid))
                .filter((m): m is LanHistoryMessage => Boolean(m));
            localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
        } catch {
            // Ignore storage quota errors
        }
    }

    public has(uid: string): boolean {
        return this.byUid.has(uid);
    }

    /** Record a non-file message idempotently. Returns true if newly inserted. */
    public add(msg: LanHistoryMessage): boolean {
        if (!msg.uid || this.byUid.has(msg.uid)) return false;
        this.byUid.set(msg.uid, msg);
        this.orderedUids.push(msg.uid);
        while (this.orderedUids.length > MAX_STORED_HISTORY) {
            const dropped = this.orderedUids.shift();
            if (dropped) this.byUid.delete(dropped);
        }
        this.persist();
        return true;
    }

    /** Up to 200 most recent non-file message UIDs for history-digest exchange. */
    public getDigestUids(): string[] {
        return this.orderedUids.slice(-MAX_DIGEST_UIDS);
    }

    /** Return up to 80 missing non-file messages absent from the remote peer's digest. */
    public buildPatch(remoteUids: string[]): LanHistoryMessage[] {
        const remoteSet = new Set(remoteUids);
        const missing: LanHistoryMessage[] = [];
        for (let i = this.orderedUids.length - 1; i >= 0 && missing.length < MAX_PATCH_MESSAGES; i--) {
            const uid = this.orderedUids[i];
            if (!remoteSet.has(uid)) {
                const msg = this.byUid.get(uid);
                if (msg) missing.push(msg);
            }
        }
        return missing.reverse();
    }

    public getRecentChat(limit = 50): LanHistoryMessage[] {
        const chats: LanHistoryMessage[] = [];
        for (let i = this.orderedUids.length - 1; i >= 0 && chats.length < limit; i--) {
            const msg = this.byUid.get(this.orderedUids[i]);
            if (msg && msg.kind === "chat") {
                chats.push(msg);
            }
        }
        return chats.reverse();
    }

    public clear(): void {
        this.byUid.clear();
        this.orderedUids = [];
        try {
            localStorage.removeItem(HISTORY_KEY);
        } catch {
            // Ignore
        }
    }
}
