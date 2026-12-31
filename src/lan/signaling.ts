import type { LanSignalMessage, LanSignalType } from "./types.js";

const BROADCAST_CHANNEL_NAME = "lanbridge-pair-signal";
const POLL_INTERVAL_MS = 1800;

export interface SignalSendArgs {
    roomKey: string;
    fromPeerId: string;
    toPeerId: string;
    signalType: LanSignalType;
    payload: unknown;
}

export class LanSignalingHub {
    private localPeerId: string;
    private bc: BroadcastChannel | null = null;
    private watchedRooms = new Set<string>();
    private pollTimer: ReturnType<typeof setInterval> | null = null;
    private mailboxReachable = true;
    private lastMailboxCheck = 0;

    private onSignal: (msg: LanSignalMessage, source: "mesh" | "broadcast" | "mailbox") => void;
    private sendViaMesh: (args: SignalSendArgs) => boolean;

    constructor(
        localPeerId: string,
        onSignal: (msg: LanSignalMessage, source: "mesh" | "broadcast" | "mailbox") => void,
        sendViaMesh: (args: SignalSendArgs) => boolean
    ) {
        this.localPeerId = localPeerId;
        this.onSignal = onSignal;
        this.sendViaMesh = sendViaMesh;
        this.initBroadcastChannel();
    }

    private initBroadcastChannel(): void {
        if (typeof BroadcastChannel === "undefined") return;
        try {
            this.bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
            this.bc.onmessage = (ev: MessageEvent) => {
                const msg = ev.data as LanSignalMessage | null;
                if (!msg || msg.type !== "signal") return;
                if (msg.toPeerId !== this.localPeerId) return;
                if (msg.fromPeerId === this.localPeerId) return;
                this.onSignal(msg, "broadcast");
            };
        } catch {
            this.bc = null;
        }
    }

    public watchRoom(roomKey: string): void {
        if (!roomKey) return;
        this.watchedRooms.add(roomKey.toLowerCase());
        this.ensurePolling();
    }

    public unwatchRoom(roomKey: string): void {
        this.watchedRooms.delete(roomKey.toLowerCase());
        if (this.watchedRooms.size === 0 && this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
    }

    /** Route a signal across all three fallback paths: mesh relay, BroadcastChannel, and optional Express mailbox. */
    public async send(args: SignalSendArgs): Promise<void> {
        const msg: LanSignalMessage = {
            type: "signal",
            roomKey: args.roomKey.toLowerCase(),
            fromPeerId: args.fromPeerId,
            toPeerId: args.toPeerId,
            signalType: args.signalType,
            payload: args.payload,
            ts: Date.now(),
        };

        // Fallback path 1: Mesh-signal relay through any still-connected third peer
        try {
            this.sendViaMesh(args);
        } catch {
            // Continue to next path
        }

        // Fallback path 2: Same-device tabs via BroadcastChannel('lanbridge-pair-signal')
        if (this.bc) {
            try {
                this.bc.postMessage(msg);
            } catch {
                // Continue to next path
            }
        }

        // Fallback path 3: Optional in-memory Express mailbox (/api/signal/send) when reachable
        await this.sendViaMailbox(msg);
    }

    private async sendViaMailbox(msg: LanSignalMessage): Promise<void> {
        const now = Date.now();
        if (!this.mailboxReachable && now - this.lastMailboxCheck < 15000) {
            return;
        }
        try {
            const res = await fetch("/api/signal/send", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    roomKey: msg.roomKey,
                    fromPeerId: msg.fromPeerId,
                    toPeerId: msg.toPeerId,
                    signalType: msg.signalType,
                    payload: msg.payload,
                }),
            });
            this.lastMailboxCheck = now;
            if (res.ok) {
                this.mailboxReachable = true;
            } else if (res.status === 404 || res.status === 405 || res.status >= 500) {
                this.mailboxReachable = false;
            }
        } catch {
            this.lastMailboxCheck = now;
            this.mailboxReachable = false;
        }
    }

    private ensurePolling(): void {
        if (this.pollTimer || this.watchedRooms.size === 0) return;
        this.pollTimer = setInterval(() => {
            void this.pollMailbox();
        }, POLL_INTERVAL_MS);
    }

    private async pollMailbox(): Promise<void> {
        const now = Date.now();
        if (!this.mailboxReachable && now - this.lastMailboxCheck < 15000) {
            return;
        }
        for (const roomKey of Array.from(this.watchedRooms)) {
            try {
                const url = `/api/signal/poll?roomKey=${encodeURIComponent(roomKey)}&peerId=${encodeURIComponent(this.localPeerId)}`;
                const res = await fetch(url, { cache: "no-store" });
                this.lastMailboxCheck = Date.now();
                if (!res.ok) {
                    if (res.status === 404 || res.status === 405 || res.status >= 500) {
                        this.mailboxReachable = false;
                    }
                    continue;
                }
                this.mailboxReachable = true;
                const data = (await res.json()) as {
                    signals?: Array<{
                        fromPeerId: string;
                        toPeerId: string;
                        signalType: LanSignalType;
                        payload: unknown;
                        ts: number;
                    }>;
                };
                if (Array.isArray(data.signals)) {
                    for (const sig of data.signals) {
                        this.onSignal(
                            {
                                type: "signal",
                                roomKey,
                                fromPeerId: sig.fromPeerId,
                                toPeerId: sig.toPeerId,
                                signalType: sig.signalType,
                                payload: sig.payload,
                                ts: sig.ts,
                            },
                            "mailbox"
                        );
                    }
                }
            } catch {
                this.lastMailboxCheck = Date.now();
                this.mailboxReachable = false;
            }
        }
    }

    public destroy(): void {
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
        if (this.bc) {
            try {
                this.bc.close();
            } catch {
                // Ignore
            }
            this.bc = null;
        }
        this.watchedRooms.clear();
    }
}
