import type { WebChessGame } from "./web_chess_game.js";
import { BoardPosition } from "../core/board_position.js";
import { ChessGame } from "../core/chess_game.js";
import { generateRandomHex } from "../lan/codec.js";
import { KeepAliveStatus, LanKeepAliveManager } from "../lan/keep_alive.js";
import { LanBridge } from "../lan/lan_bridge.js";
import type {
    LanChessEvent,
    LanFileMeta,
    LanHealthSnapshot,
    LanHistoryMessage,
} from "../lan/types.js";

export type LanSeat = "w" | "b" | "spectator";

export interface LanChatEntry {
    uid: string;
    fromPeerId: string;
    fromName: string;
    text: string;
    ts: number;
    isSelf: boolean;
}

export class LanController {
    private gameCtrl: WebChessGame;
    public bridge: LanBridge;
    public keepAlive: LanKeepAliveManager;

    public gameId: string | null = null;
    public whitePeerId: string | null = null;
    public blackPeerId: string | null = null;
    public chatMessages: LanChatEntry[] = [];
    public files: LanFileMeta[] = [];
    public keepAliveStatus: KeepAliveStatus = {
        wakeLockActive: false,
        audioActive: false,
        pipActive: false,
    };
    public lastNotice: { text: string; tone: "info" | "ok" | "warn" | "error"; ts: number } | null = null;
    public pendingDrawFromPeer: string | null = null;
    public pendingUndoFromPeer: { peerId: string; ply: number } | null = null;
    public isApplyingRemote = false;

    private uiRenderCallback: (() => void) | null = null;

    constructor(gameCtrl: WebChessGame) {
        this.gameCtrl = gameCtrl;
        this.bridge = new LanBridge({
            onStateChange: () => this.handleStateChange(),
            onMessage: (msg, isBackfill) => this.handleIncomingMessage(msg, isBackfill),
            onPeerConnected: (peerId, name) => this.handlePeerConnected(peerId, name),
            onPeerDisconnected: (_peerId, reason) => this.handlePeerDisconnected(reason),
            onFileListChange: (files) => {
                this.files = files;
                this.renderUI();
            },
            onFileReceived: (meta) => {
                this.setNotice(`Received file: ${meta.name} (${meta.storageBackend?.toUpperCase() || "saved"})`, "ok");
                this.renderUI();
            },
            onNotice: (text, tone = "info") => this.setNotice(text, tone),
        });

        this.keepAlive = new LanKeepAliveManager(
            () => {
                const peer = this.bridge.getPrimaryConnectedPeer();
                const turn = this.gameCtrl.game.getTurnPlayer() === "w" ? "White" : "Black";
                const mySeat = this.getLocalSeat();
                const seatLabel = mySeat === "w" ? "You: White" : mySeat === "b" ? "You: Black" : "Spectator";
                const rtt = peer?.rttMs !== null && peer?.rttMs !== undefined ? `${peer.rttMs} ms` : "—";
                return {
                    title: peer ? `LAN · ${peer.displayName}` : "LAN Chess",
                    line1: peer ? `${turn} to move · ${seatLabel}` : "Waiting for peer connection",
                    line2: peer ? `RTT ${rtt} · ${peer.phase}` : "Local Wi-Fi P2P (no STUN)",
                    healthy: Boolean(peer && peer.phase === "connected"),
                };
            },
            (status) => {
                this.keepAliveStatus = status;
                this.renderUI();
            }
        );

        // Seed chat list from stored history
        for (const m of this.bridge.history.getRecentChat(40)) {
            const payload = m.payload as { text?: string };
            if (payload && typeof payload.text === "string") {
                this.chatMessages.push({
                    uid: m.uid,
                    fromPeerId: m.fromPeerId,
                    fromName: m.fromName,
                    text: payload.text,
                    ts: m.ts,
                    isSelf: m.fromPeerId === this.bridge.profile.peerId,
                });
            }
        }
    }

    public setUIRenderer(cb: () => void): void {
        this.uiRenderCallback = cb;
    }

    public renderUI(): void {
        this.uiRenderCallback?.();
        if (this.gameCtrl.gameMode === "lan_multiplayer") {
            this.gameCtrl.updatePlayerLabels();
            this.gameCtrl.updateStatusBar();
        }
    }

    public setNotice(text: string, tone: "info" | "ok" | "warn" | "error" = "info"): void {
        this.lastNotice = { text, tone, ts: Date.now() };
        this.renderUI();
    }

    public getPrimaryPeer(): LanHealthSnapshot | null {
        return this.bridge.getPrimaryConnectedPeer();
    }

    public getOpponentName(): string {
        const peer = this.bridge.getPrimaryConnectedPeer();
        if (peer) return peer.displayName;
        const all = this.bridge.getPeerSnapshots();
        if (all.length > 0) return all[0].displayName;
        return "Waiting for peer";
    }

    public getLocalSeat(): LanSeat {
        const myId = this.bridge.profile.peerId;
        if (this.whitePeerId === myId) return "w";
        if (this.blackPeerId === myId) return "b";
        if (!this.whitePeerId || !this.blackPeerId) {
            const peer = this.bridge.getPrimaryConnectedPeer();
            if (!peer) return "w";
            return myId < peer.peerId ? "w" : "b";
        }
        return "spectator";
    }

    public isLocalTurn(): boolean {
        if (this.gameCtrl.gameMode !== "lan_multiplayer") return true;
        if (!this.bridge.getPrimaryConnectedPeer()) return false;
        const seat = this.getLocalSeat();
        if (seat === "spectator") return false;
        return this.gameCtrl.game.getTurnPlayer() === seat;
    }

    public getTurnStatusText(): string {
        const peer = this.bridge.getPrimaryConnectedPeer();
        const all = this.bridge.getPeerSnapshots();
        if (!peer) {
            if (all.some((p) => p.phase === "reconnecting")) {
                const attempt = all[0].reconnectAttempt;
                return `Reconnecting to ${all[0].displayName} (attempt ${attempt}/12)...`;
            }
            if (all.some((p) => p.phase === "connecting" || p.phase === "gathering")) {
                return "Connecting over local Wi-Fi...";
            }
            return "LAN Mode — Open Connect to pair via QR code";
        }
        const seat = this.getLocalSeat();
        if (seat === "spectator") {
            return `Spectating LAN match · ${this.gameCtrl.game.getTurnPlayer() === "w" ? "White" : "Black"} to move`;
        }
        const myTurn = this.gameCtrl.game.getTurnPlayer() === seat;
        const rtt = peer.rttMs !== null ? ` (${peer.rttMs} ms)` : "";
        return myTurn
            ? `Your turn (${seat === "w" ? "White" : "Black"})${rtt}`
            : `Waiting for ${peer.displayName}${rtt}`;
    }

    private handleStateChange(): void {
        this.renderUI();
    }

    private handlePeerConnected(peerId: string, name: string): void {
        this.setNotice(`Connected to ${name} on local Wi-Fi`, "ok");

        // Automatically acquire Wake Lock when a LAN session connects (safe no-op if unsupported)
        void this.keepAlive.setWakeLock(true);

        // Assign equal-peer seats deterministically if no active game is running yet
        if (!this.gameId || (!this.whitePeerId && !this.blackPeerId)) {
            const myId = this.bridge.profile.peerId;
            if (myId < peerId) {
                this.whitePeerId = myId;
                this.blackPeerId = peerId;
            } else {
                this.whitePeerId = peerId;
                this.blackPeerId = myId;
            }
            this.gameId = `lan-${this.whitePeerId.slice(-4)}-${this.blackPeerId.slice(-4)}`;
            if (this.gameCtrl.gameMode === "lan_multiplayer") {
                this.applyBoardOrientation();
            }
        } else {
            // Reconnected mid-game or 3rd peer joined as relay/spectator: share current board snapshot
            const snap = this.gameCtrl.game;
            this.bridge.broadcastData("chess", {
                event: "sync-state",
                data: {
                    gameId: this.gameId,
                    whitePeerId: this.whitePeerId || "",
                    blackPeerId: this.blackPeerId || "",
                    fen: snap.toFEN(),
                    moveHistory: [...snap.moveHistory],
                    ply: snap.moveHistory.length,
                    state: snap.state,
                    whiteTime: this.gameCtrl.clock.whiteTime,
                    blackTime: this.gameCtrl.clock.blackTime,
                    initialSeconds: this.gameCtrl.clock.initialTime,
                    incrementSeconds: this.gameCtrl.clock.incrementSeconds,
                },
            } as LanChessEvent);
        }

        if (this.gameCtrl.gameMode === "lan_multiplayer") {
            this.gameCtrl.refresh();
        }
        this.renderUI();
    }

    private handlePeerDisconnected(reason: string): void {
        this.setNotice(`Peer disconnected: ${reason}`, "warn");
        if (!this.bridge.getPrimaryConnectedPeer()) {
            void this.keepAlive.setWakeLock(false);
        }
        this.renderUI();
    }

    public applyBoardOrientation(): void {
        if (this.gameCtrl.dualBoardMode) return;
        const seat = this.getLocalSeat();
        const shouldFlip = seat === "b";
        if (this.gameCtrl.boardElement.isFlipped !== shouldFlip) {
            this.gameCtrl.boardElement.setFlipped(shouldFlip);
            if (this.gameCtrl.secondBoardElement) {
                this.gameCtrl.secondBoardElement.setFlipped(!shouldFlip);
            }
        }
    }

    public startNewLanMatch(myPreferredColor: "w" | "b" | "random" = "w"): void {
        const peer = this.bridge.getPrimaryConnectedPeer();
        if (!peer) {
            this.setNotice("Connect to a peer first before starting a LAN match.", "warn");
            return;
        }
        const myId = this.bridge.profile.peerId;
        const chosen: "w" | "b" =
            myPreferredColor === "random" ? (Math.random() < 0.5 ? "w" : "b") : myPreferredColor;

        const whitePeerId = chosen === "w" ? myId : peer.peerId;
        const blackPeerId = chosen === "w" ? peer.peerId : myId;
        const gameId = `g-${generateRandomHex(6)}`;
        const initialSeconds = this.gameCtrl.clock.initialTime;
        const incrementSeconds = this.gameCtrl.clock.incrementSeconds;
        const startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

        this.applyNewLanGame(gameId, whitePeerId, blackPeerId, initialSeconds, incrementSeconds, startFen);

        this.bridge.broadcastData("chess", {
            event: "new-game",
            data: {
                gameId,
                whitePeerId,
                blackPeerId,
                initialSeconds,
                incrementSeconds,
                startFen,
            },
        } as LanChessEvent);
    }

    private applyNewLanGame(
        gameId: string,
        whitePeerId: string,
        blackPeerId: string,
        initialSeconds: number,
        incrementSeconds: number,
        startFen: string
    ): void {
        this.isApplyingRemote = true;
        try {
            this.gameId = gameId;
            this.whitePeerId = whitePeerId;
            this.blackPeerId = blackPeerId;
            this.pendingDrawFromPeer = null;
            this.pendingUndoFromPeer = null;

            this.gameCtrl.cancelPendingAI();
            this.gameCtrl.gameMode = "lan_multiplayer";
            const selectMode = document.getElementById("select-mode") as HTMLSelectElement | null;
            if (selectMode) selectMode.value = "lan_multiplayer";

            const nextGame = new ChessGame();
            if (startFen) {
                try {
                    nextGame.loadFEN(startFen);
                } catch {
                    // Use standard start
                }
            }
            this.gameCtrl.game = nextGame;
            this.gameCtrl.boardElement.game = nextGame;
            if (this.gameCtrl.secondBoardElement) this.gameCtrl.secondBoardElement.game = nextGame;
            this.gameCtrl.undoStack = [];
            this.gameCtrl.redoStack = [];
            this.gameCtrl.moveQualities = [];
            this.gameCtrl.lastEvalScore = 0;
            this.gameCtrl.engineEvalOverride = null;
            this.gameCtrl.viewingPly = null;
            this.gameCtrl.endCardDismissed = false;
            this.gameCtrl.clock.pause();
            this.gameCtrl.clock.setTime(initialSeconds, incrementSeconds);

            this.gameCtrl.syncModePanels();
            this.gameCtrl.updateClockVisibility();
            this.applyBoardOrientation();
            this.gameCtrl.boardElement.rebuildBoard();
            this.gameCtrl.secondBoardElement?.rebuildBoard();
            this.gameCtrl.refresh();
        } finally {
            this.isApplyingRemote = false;
        }
        this.renderUI();
    }

    public broadcastLocalMove(from: BoardPosition, to: BoardPosition, promotion?: string): void {
        if (this.isApplyingRemote || this.gameCtrl.gameMode !== "lan_multiplayer") return;
        const g = this.gameCtrl.game;
        if (!this.gameId) {
            const peer = this.bridge.getPrimaryConnectedPeer();
            if (peer) {
                const myId = this.bridge.profile.peerId;
                this.whitePeerId = myId < peer.peerId ? myId : peer.peerId;
                this.blackPeerId = myId < peer.peerId ? peer.peerId : myId;
                this.gameId = `lan-${this.whitePeerId.slice(-4)}-${this.blackPeerId.slice(-4)}`;
            } else {
                return;
            }
        }
        const ev: LanChessEvent = {
            event: "move",
            data: {
                gameId: this.gameId,
                ply: g.moveHistory.length,
                from: { i: from.i, j: from.j },
                to: { i: to.i, j: to.j },
                promotion,
                fen: g.toFEN(),
                san: g.moveHistory[g.moveHistory.length - 1] || "",
                whiteTime: this.gameCtrl.clock.whiteTime,
                blackTime: this.gameCtrl.clock.blackTime,
            },
        };
        this.bridge.broadcastData("chess", ev);
    }

    public sendChat(text: string): boolean {
        const clean = text.trim().slice(0, 500);
        if (!clean) return false;
        const msg = this.bridge.broadcastData("chat", { text: clean });
        this.chatMessages.push({
            uid: msg.uid,
            fromPeerId: msg.fromPeerId,
            fromName: msg.fromName,
            text: clean,
            ts: msg.ts,
            isSelf: true,
        });
        if (this.chatMessages.length > 80) this.chatMessages.shift();
        this.renderUI();
        return true;
    }

    public sendDrawOffer(): void {
        if (!this.gameId) return;
        this.bridge.broadcastData("chess", { event: "draw-offer", gameId: this.gameId } as LanChessEvent);
        this.setNotice("Draw offer sent to opponent.", "info");
    }

    public sendDrawResponse(accept: boolean): void {
        if (!this.gameId) return;
        this.pendingDrawFromPeer = null;
        this.bridge.broadcastData("chess", {
            event: accept ? "draw-accept" : "draw-decline",
            gameId: this.gameId,
        } as LanChessEvent);
        this.renderUI();
    }

    public sendResign(): void {
        const seat = this.getLocalSeat();
        if (!this.gameId || seat === "spectator") return;
        this.bridge.broadcastData("chess", {
            event: "resign",
            gameId: this.gameId,
            colour: seat,
        } as LanChessEvent);
    }

    public sendUndoRequest(): void {
        if (!this.gameId || this.gameCtrl.game.moveHistory.length === 0) return;
        this.bridge.broadcastData("chess", {
            event: "undo-request",
            gameId: this.gameId,
            ply: this.gameCtrl.game.moveHistory.length,
        } as LanChessEvent);
        this.setNotice("Undo request sent to opponent.", "info");
    }

    public respondUndoRequest(accept: boolean): void {
        if (!this.pendingUndoFromPeer || !this.gameId) return;
        const { ply } = this.pendingUndoFromPeer;
        this.pendingUndoFromPeer = null;
        this.bridge.broadcastData("chess", {
            event: accept ? "undo-accept" : "undo-decline",
            gameId: this.gameId,
            ply,
        } as LanChessEvent);
        if (accept && this.gameCtrl.undoStack.length > 0) {
            this.isApplyingRemote = true;
            try {
                this.gameCtrl.undo();
            } finally {
                this.isApplyingRemote = false;
            }
        }
        this.renderUI();
    }

    private handleIncomingMessage(msg: LanHistoryMessage, isBackfill: boolean): void {
        if (msg.kind === "chat") {
            const data = msg.payload as { text?: string };
            if (data && typeof data.text === "string" && !this.chatMessages.some((c) => c.uid === msg.uid)) {
                this.chatMessages.push({
                    uid: msg.uid,
                    fromPeerId: msg.fromPeerId,
                    fromName: msg.fromName,
                    text: data.text,
                    ts: msg.ts,
                    isSelf: msg.fromPeerId === this.bridge.profile.peerId,
                });
                if (this.chatMessages.length > 80) this.chatMessages.shift();
                this.renderUI();
            }
            return;
        }

        if (msg.kind === "chess") {
            const ev = msg.payload as LanChessEvent;
            if (!ev || typeof ev.event !== "string") return;
            this.handleChessEvent(ev, msg.fromName, isBackfill);
        }
    }

    private handleChessEvent(ev: LanChessEvent, fromName: string, isBackfill: boolean): void {
        switch (ev.event) {
            case "new-game": {
                if (isBackfill && this.gameId && this.gameId !== ev.data.gameId) return;
                this.applyNewLanGame(
                    ev.data.gameId,
                    ev.data.whitePeerId,
                    ev.data.blackPeerId,
                    ev.data.initialSeconds,
                    ev.data.incrementSeconds,
                    ev.data.startFen
                );
                this.setNotice(`New LAN match started with ${fromName}`, "ok");
                break;
            }
            case "move": {
                const d = ev.data;
                if (this.gameId && d.gameId !== this.gameId) return;
                // Idempotent duplicate guard
                if (d.ply <= this.gameCtrl.game.moveHistory.length) return;

                if (d.ply > this.gameCtrl.game.moveHistory.length + 1) {
                    // Missed intermediate move(s) — load authoritative FEN directly
                    this.isApplyingRemote = true;
                    try {
                        this.gameCtrl.game.loadFEN(d.fen);
                        this.gameCtrl.boardElement.rebuildBoard();
                        this.gameCtrl.secondBoardElement?.rebuildBoard();
                        this.gameCtrl.refresh();
                    } finally {
                        this.isApplyingRemote = false;
                    }
                    return;
                }

                this.isApplyingRemote = true;
                try {
                    const g = this.gameCtrl.game;
                    const piece = g.boardState[d.from.i]?.[d.from.j];
                    const dest = new BoardPosition(d.to.i, d.to.j);
                    if (piece && piece.name !== "empty") {
                        this.gameCtrl.pushUndoSnapshot();
                        this.gameCtrl.endCardDismissed = false;
                        this.gameCtrl.engineEvalOverride = null;
                        g.makeMove(piece, dest);
                        if ((g.state as string) === "promotion") {
                            g.submitPromotionChoice(d.promotion || "Queen");
                        }
                        if (this.gameCtrl.clock.initialTime > 0) {
                            this.gameCtrl.clock.whiteTime = d.whiteTime;
                            this.gameCtrl.clock.blackTime = d.blackTime;
                            if (g.state === "ongoing") {
                                this.gameCtrl.clock.start();
                                this.gameCtrl.clock.activePlayer = g.getTurnPlayer();
                            }
                        }
                        this.gameCtrl.soundManager.playMove();
                        this.gameCtrl.refresh();
                    } else if (d.fen) {
                        g.loadFEN(d.fen);
                        this.gameCtrl.boardElement.rebuildBoard();
                        this.gameCtrl.secondBoardElement?.rebuildBoard();
                        this.gameCtrl.refresh();
                    }
                } finally {
                    this.isApplyingRemote = false;
                }
                break;
            }
            case "sync-state": {
                const s = ev.data;
                if (this.gameId && s.gameId !== this.gameId && !isBackfill) {
                    // Adopt newer state if we had no moves yet
                    if (this.gameCtrl.game.moveHistory.length > 0) return;
                }
                if (s.ply <= this.gameCtrl.game.moveHistory.length && this.gameId === s.gameId) return;
                this.isApplyingRemote = true;
                try {
                    this.gameId = s.gameId;
                    this.whitePeerId = s.whitePeerId;
                    this.blackPeerId = s.blackPeerId;
                    this.gameCtrl.game.loadFEN(s.fen);
                    this.gameCtrl.game.moveHistory = [...s.moveHistory];
                    this.gameCtrl.game.state = s.state;
                    this.gameCtrl.clock.setTime(s.initialSeconds, s.incrementSeconds);
                    this.gameCtrl.clock.whiteTime = s.whiteTime;
                    this.gameCtrl.clock.blackTime = s.blackTime;
                    this.gameCtrl.boardElement.rebuildBoard();
                    this.gameCtrl.secondBoardElement?.rebuildBoard();
                    this.gameCtrl.refresh();
                } finally {
                    this.isApplyingRemote = false;
                }
                break;
            }
            case "draw-offer": {
                if (isBackfill || (this.gameId && ev.gameId !== this.gameId)) return;
                this.pendingDrawFromPeer = fromName;
                const textEl = document.getElementById("draw-offer-text");
                if (textEl) textEl.innerText = `${fromName} offers a draw. Do you accept?`;
                const modal = document.getElementById("modal-draw-offer");
                if (modal) modal.style.display = "flex";
                break;
            }
            case "draw-accept": {
                if (this.gameId && ev.gameId !== this.gameId) return;
                this.isApplyingRemote = true;
                try {
                    this.gameCtrl.acceptDraw();
                } finally {
                    this.isApplyingRemote = false;
                }
                break;
            }
            case "draw-decline": {
                if (this.gameId && ev.gameId !== this.gameId) return;
                this.setNotice(`${fromName} declined the draw offer.`, "info");
                break;
            }
            case "resign": {
                if (this.gameId && ev.gameId !== this.gameId) return;
                this.isApplyingRemote = true;
                try {
                    this.gameCtrl.game.state = "resigned";
                    this.gameCtrl.clock.pause();
                    this.gameCtrl.soundManager.playGameEnd();
                    this.gameCtrl.showEndCard();
                    this.gameCtrl.refresh();
                    this.setNotice(`${fromName} resigned.`, "ok");
                } finally {
                    this.isApplyingRemote = false;
                }
                break;
            }
            case "undo-request": {
                if (isBackfill || (this.gameId && ev.gameId !== this.gameId)) return;
                this.pendingUndoFromPeer = { peerId: fromName, ply: ev.ply };
                this.setNotice(`${fromName} requested to undo the last move.`, "info");
                this.renderUI();
                break;
            }
            case "undo-accept": {
                if (this.gameId && ev.gameId !== this.gameId) return;
                this.isApplyingRemote = true;
                try {
                    if (this.gameCtrl.undoStack.length > 0) this.gameCtrl.undo();
                } finally {
                    this.isApplyingRemote = false;
                }
                this.setNotice(`${fromName} accepted your undo request.`, "ok");
                break;
            }
            case "undo-decline": {
                if (this.gameId && ev.gameId !== this.gameId) return;
                this.setNotice(`${fromName} declined the undo request.`, "warn");
                break;
            }
        }
    }

    public async disconnect(): Promise<void> {
        this.bridge.disconnectAll();
        await this.keepAlive.releaseAll();
        this.setNotice("Disconnected from LAN session.", "info");
        this.renderUI();
    }
}
