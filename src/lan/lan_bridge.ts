import {
    decodeLanSignal,
    encodeLanSignal,
    generateMessageUid,
    generatePairKey,
} from "./codec.js";
import { LanFileTransferManager } from "./file_transfer.js";
import { LanSignalingHub, SignalSendArgs } from "./signaling.js";
import {
    LanHistoryStore,
    loadLocalPeerProfile,
    loadSavedPairings,
    removeSavedPairing,
    saveLocalPeerProfile,
    upsertSavedPairing,
} from "./storage.js";
import type {
    LanControlMessage,
    LanEncodedPayload,
    LanFileMeta,
    LanHealthSnapshot,
    LanHistoryMessage,
    LanPeerProfile,
    LanPeerSummary,
    LanSavedPairing,
    LanSignalMessage,
} from "./types.js";

export const DATA_CHANNEL_NAME = "local-sync";
export const ICE_GATHER_TIMEOUT_MS = 4000;
export const HEARTBEAT_INTERVAL_MS = 4000;
export const HEARTBEAT_MISSED_LIMIT = 5;
export const HEARTBEAT_INACTIVITY_MS = 22000;
export const GRACE_DISCONNECTED_MS = 15000;
export const GRACE_FAILED_MS = 8000;
export const RECONNECT_BACKOFF_MS = [1500, 3000, 6000, 10000, 15000];
export const MAX_RECONNECT_ATTEMPTS = 12;

interface PeerSession {
    peerId: string;
    displayName: string;
    pc: RTCPeerConnection;
    dc: RTCDataChannel | null;
    pairKey: string | null;
    phase: LanHealthSnapshot["phase"];
    rttMs: number | null;
    missedPings: number;
    pendingPingId: string | null;
    pendingPingSentAt: number;
    lastActivityAt: number;
    manualDisconnect: boolean;
    reconnectAttempt: number;
    reconnectTimer: ReturnType<typeof setTimeout> | null;
    graceTimer: ReturnType<typeof setTimeout> | null;
    graceDeadlineMs: number | null;
    heartbeatTimer: ReturnType<typeof setInterval> | null;
    makingOffer: boolean;
}

export interface LanBridgeCallbacks {
    onStateChange: () => void;
    onMessage: (msg: LanHistoryMessage, isBackfill: boolean) => void;
    onPeerConnected: (peerId: string, displayName: string) => void;
    onPeerDisconnected: (peerId: string, reason: string) => void;
    onFileListChange: (files: LanFileMeta[]) => void;
    onFileReceived: (meta: LanFileMeta) => void;
    onNotice: (text: string, tone?: "info" | "ok" | "warn" | "error") => void;
}

export class LanBridge {
    public profile: LanPeerProfile;
    public history: LanHistoryStore;
    public fileTransfer: LanFileTransferManager;
    private signaling: LanSignalingHub;
    private peers = new Map<string, PeerSession>();
    private pendingInitiatorSession: {
        tempKey: string;
        pc: RTCPeerConnection;
        dc: RTCDataChannel;
    } | null = null;
    private knownPeers = new Map<string, LanPeerSummary>();
    private callbacks: LanBridgeCallbacks;
    private destroyed = false;

    constructor(callbacks: LanBridgeCallbacks) {
        this.callbacks = callbacks;
        this.profile = loadLocalPeerProfile();
        this.history = new LanHistoryStore();
        this.fileTransfer = new LanFileTransferManager((files) => {
            this.callbacks.onFileListChange(files);
        });
        this.signaling = new LanSignalingHub(
            this.profile.peerId,
            (msg, source) => this.handleIncomingSignal(msg, source),
            (args) => this.relaySignalViaMesh(args)
        );

        // Watch all previously saved pairings so reconnect signals can arrive automatically
        for (const p of loadSavedPairings()) {
            this.signaling.watchRoom(p.pairKey);
        }
    }

    public setDisplayName(name: string): void {
        const clean = name.trim().slice(0, 28);
        if (!clean) return;
        this.profile = { ...this.profile, displayName: clean, ts: Date.now() };
        saveLocalPeerProfile(this.profile);
        this.broadcastControl({ type: "peer-hello", profile: this.profile });
        this.callbacks.onStateChange();
    }

    public getSavedPairings(): LanSavedPairing[] {
        return loadSavedPairings();
    }

    public forgetPairing(peerId: string): void {
        const existing = loadSavedPairings().find((p) => p.peerId === peerId);
        if (existing) this.signaling.unwatchRoom(existing.pairKey);
        removeSavedPairing(peerId);
        this.callbacks.onStateChange();
    }

    public getPeerSnapshots(): LanHealthSnapshot[] {
        return Array.from(this.peers.values()).map((s) => ({
            peerId: s.peerId,
            displayName: s.displayName,
            phase: s.phase,
            iceState: s.pc.iceConnectionState || "none",
            connState: s.pc.connectionState || "none",
            rttMs: s.rttMs,
            missedPings: s.missedPings,
            lastActivityAt: s.lastActivityAt,
            reconnectAttempt: s.reconnectAttempt,
            pairKey: s.pairKey,
            graceDeadlineMs: s.graceDeadlineMs,
        }));
    }

    public getConnectedPeers(): LanHealthSnapshot[] {
        return this.getPeerSnapshots().filter((p) => p.phase === "connected");
    }

    public getPrimaryConnectedPeer(): LanHealthSnapshot | null {
        const connected = this.getConnectedPeers();
        return connected.length > 0 ? connected[0] : null;
    }

    public hasPendingOffer(): boolean {
        return this.pendingInitiatorSession !== null;
    }

    /**
     * Briefly request camera permission so browsers like iOS Safari expose real LAN
     * IPv4 host candidates instead of masked .local mDNS names. Stops tracks immediately.
     */
    private async nudgeLanHostCandidates(): Promise<void> {
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            for (const track of stream.getTracks()) {
                track.stop();
            }
        } catch {
            // Permission denied or camera unavailable — proceed cleanly anyway
        }
    }

    private createPeerConnection(): RTCPeerConnection {
        // Strictly local Wi-Fi network: empty ICE server list (no STUN or TURN relays)
        return new RTCPeerConnection({ iceServers: [] });
    }

    private waitForIceGathering(pc: RTCPeerConnection, timeoutMs = ICE_GATHER_TIMEOUT_MS): Promise<void> {
        if (pc.iceGatheringState === "complete") return Promise.resolve();
        return new Promise((resolve) => {
            let done = false;
            const finish = () => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                pc.removeEventListener("icegatheringstatechange", onStateChange);
                resolve();
            };
            const onStateChange = () => {
                if (pc.iceGatheringState === "complete") finish();
            };
            const timer = setTimeout(finish, timeoutMs);
            pc.addEventListener("icegatheringstatechange", onStateChange);
        });
    }

    /** Step 1 (Initiator): Create Offer QR payload (LB1:Z: or LB1:R:) with local-only ICE candidates. */
    public async createOffer(): Promise<LanEncodedPayload> {
        this.cancelPendingOffer();
        await this.nudgeLanHostCandidates();

        const pc = this.createPeerConnection();
        const dc = pc.createDataChannel(DATA_CHANNEL_NAME, { ordered: true });
        dc.binaryType = "arraybuffer";

        const tempKey = `pending-${Date.now()}`;
        this.pendingInitiatorSession = { tempKey, pc, dc };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await this.waitForIceGathering(pc, ICE_GATHER_TIMEOUT_MS);

        const localDesc = pc.localDescription;
        if (!localDesc?.sdp) {
            this.cancelPendingOffer();
            throw new Error("Could not generate local WebRTC offer SDP.");
        }

        const encoded = encodeLanSignal({
            type: "offer",
            sdp: localDesc.sdp,
            peerId: this.profile.peerId,
            displayName: this.profile.displayName,
        });
        this.callbacks.onStateChange();
        return encoded;
    }

    public cancelPendingOffer(): void {
        if (!this.pendingInitiatorSession) return;
        try {
            this.pendingInitiatorSession.dc.close();
        } catch {
            // Ignore
        }
        try {
            this.pendingInitiatorSession.pc.close();
        } catch {
            // Ignore
        }
        this.pendingInitiatorSession = null;
        this.callbacks.onStateChange();
    }

    /** Step 2 (Responder): Accept Offer payload, gather local ICE candidates, return Answer QR payload. */
    public async acceptOfferAndCreateAnswer(rawOffer: string): Promise<{
        answer: LanEncodedPayload;
        peerId: string;
        displayName: string;
    }> {
        const decoded = decodeLanSignal(rawOffer);
        if (decoded.type !== "offer") {
            throw new Error("Expected an Offer QR code (received an Answer instead).");
        }
        if (decoded.peerId === this.profile.peerId) {
            throw new Error("Cannot connect a device to itself. Open on a second device or tab.");
        }

        await this.nudgeLanHostCandidates();

        // Tear down any previous session with this peer before starting fresh handshake
        this.closePeer(decoded.peerId, true);

        const pc = this.createPeerConnection();
        const session = this.registerSession(decoded.peerId, decoded.displayName, pc, null, decoded.pairKey || null);
        session.phase = "gathering";
        this.callbacks.onStateChange();

        pc.ondatachannel = (ev) => {
            if (ev.channel.label === DATA_CHANNEL_NAME) {
                this.attachDataChannel(session, ev.channel);
            }
        };

        await pc.setRemoteDescription({ type: "offer", sdp: decoded.sdp });
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await this.waitForIceGathering(pc, ICE_GATHER_TIMEOUT_MS);

        const localDesc = pc.localDescription;
        if (!localDesc?.sdp) {
            this.closePeer(decoded.peerId, true);
            throw new Error("Could not generate local WebRTC answer SDP.");
        }

        session.phase = "connecting";
        this.callbacks.onStateChange();

        const encoded = encodeLanSignal({
            type: "answer",
            sdp: localDesc.sdp,
            peerId: this.profile.peerId,
            displayName: this.profile.displayName,
            pairKey: session.pairKey || undefined,
        });
        return { answer: encoded, peerId: decoded.peerId, displayName: decoded.displayName };
    }

    /** Step 3 (Initiator): Complete handshake by applying the scanned/pasted Answer payload. */
    public async acceptAnswer(rawAnswer: string): Promise<{ peerId: string; displayName: string }> {
        const decoded = decodeLanSignal(rawAnswer);
        if (decoded.type !== "answer") {
            throw new Error("Expected an Answer QR code (received an Offer instead).");
        }
        if (!this.pendingInitiatorSession) {
            throw new Error("No active Offer found. Create an Offer QR first.");
        }

        const { pc, dc } = this.pendingInitiatorSession;
        this.pendingInitiatorSession = null;

        // Tear down any older session with the same peerId
        this.closePeer(decoded.peerId, true);

        const session = this.registerSession(decoded.peerId, decoded.displayName, pc, dc, decoded.pairKey || null);
        session.phase = "connecting";
        await pc.setRemoteDescription({ type: "answer", sdp: decoded.sdp });
        this.callbacks.onStateChange();
        return { peerId: decoded.peerId, displayName: decoded.displayName };
    }

    private registerSession(
        peerId: string,
        displayName: string,
        pc: RTCPeerConnection,
        dc: RTCDataChannel | null,
        pairKey: string | null
    ): PeerSession {
        const session: PeerSession = {
            peerId,
            displayName,
            pc,
            dc,
            pairKey,
            phase: "connecting",
            rttMs: null,
            missedPings: 0,
            pendingPingId: null,
            pendingPingSentAt: 0,
            lastActivityAt: Date.now(),
            manualDisconnect: false,
            reconnectAttempt: 0,
            reconnectTimer: null,
            graceTimer: null,
            graceDeadlineMs: null,
            heartbeatTimer: null,
            makingOffer: false,
        };
        this.peers.set(peerId, session);
        if (pairKey) this.signaling.watchRoom(pairKey);

        pc.onicecandidate = (ev) => {
            if (!ev.candidate || !session.pairKey) return;
            const payload = ev.candidate.toJSON();
            if (session.dc && session.dc.readyState === "open") {
                this.sendControl(session, {
                    type: "ice-restart-candidate",
                    candidate: payload,
                    fromPeerId: this.profile.peerId,
                    pairKey: session.pairKey,
                });
            }
            void this.signaling.send({
                roomKey: session.pairKey,
                fromPeerId: this.profile.peerId,
                toPeerId: session.peerId,
                signalType: "candidate",
                payload,
            });
        };

        pc.oniceconnectionstatechange = () => this.handleTransportStateChange(session);
        pc.onconnectionstatechange = () => this.handleTransportStateChange(session);

        if (dc) this.attachDataChannel(session, dc);
        return session;
    }

    private attachDataChannel(session: PeerSession, dc: RTCDataChannel): void {
        session.dc = dc;
        dc.binaryType = "arraybuffer";

        dc.onopen = () => {
            if (this.peers.get(session.peerId) !== session) return;
            session.phase = "connected";
            session.lastActivityAt = Date.now();
            session.missedPings = 0;
            session.reconnectAttempt = 0;
            this.clearGraceTimer(session);
            this.clearReconnectTimer(session);
            this.startHeartbeat(session);

            // Exchange peer-hello, peer-list, history-digest, and deterministic 18-byte pairKey
            this.sendControl(session, {
                type: "peer-hello",
                profile: this.profile,
                pairKey: session.pairKey || undefined,
            });
            this.sendControl(session, {
                type: "peer-list",
                peers: this.buildPeerList(),
            });
            this.sendControl(session, {
                type: "history-digest",
                uids: this.history.getDigestUids(),
            });

            // Lexicographically smaller peerId generates random 18-byte hex pairKey (36 chars)
            if (!session.pairKey && this.profile.peerId < session.peerId) {
                const newKey = generatePairKey();
                session.pairKey = newKey;
                this.signaling.watchRoom(newKey);
                upsertSavedPairing({
                    peerId: session.peerId,
                    displayName: session.displayName,
                    pairKey: newKey,
                });
                this.sendControl(session, {
                    type: "pair-key",
                    pairKey: newKey,
                    fromPeerId: this.profile.peerId,
                });
            } else if (session.pairKey) {
                upsertSavedPairing({
                    peerId: session.peerId,
                    displayName: session.displayName,
                    pairKey: session.pairKey,
                });
            }

            this.knownPeers.set(session.peerId, {
                peerId: session.peerId,
                displayName: session.displayName,
                pairKey: session.pairKey || undefined,
            });
            this.callbacks.onPeerConnected(session.peerId, session.displayName);
            this.callbacks.onStateChange();
        };

        dc.onmessage = (ev) => {
            if (this.peers.get(session.peerId) !== session) return;
            session.lastActivityAt = Date.now();
            session.missedPings = 0;

            if (ev.data instanceof ArrayBuffer) {
                void this.fileTransfer.handleBinaryChunk(ev.data);
                return;
            }
            if (typeof ev.data === "string") {
                try {
                    const msg = JSON.parse(ev.data) as LanControlMessage;
                    this.handleControlMessage(session, msg);
                } catch {
                    // Ignore malformed packet
                }
            }
        };

        dc.onclose = () => {
            if (this.peers.get(session.peerId) !== session) return;
            this.handleUnexpectedDrop(session, "Data channel closed");
        };

        dc.onerror = () => {
            // Transport state handler / onclose will manage grace & recovery
        };
    }

    private buildPeerList(): LanPeerSummary[] {
        const list: LanPeerSummary[] = [
            { peerId: this.profile.peerId, displayName: this.profile.displayName },
        ];
        for (const s of this.peers.values()) {
            list.push({
                peerId: s.peerId,
                displayName: s.displayName,
                pairKey: s.pairKey || undefined,
            });
        }
        return list;
    }

    private handleControlMessage(session: PeerSession, msg: LanControlMessage): void {
        switch (msg.type) {
            case "peer-hello": {
                if (msg.profile?.displayName) {
                    session.displayName = msg.profile.displayName.slice(0, 28);
                }
                if (msg.pairKey && /^[a-f0-9]{36}$/i.test(msg.pairKey)) {
                    this.adoptPairKey(session, msg.pairKey.toLowerCase());
                } else if (session.pairKey) {
                    upsertSavedPairing({
                        peerId: session.peerId,
                        displayName: session.displayName,
                        pairKey: session.pairKey,
                    });
                }
                this.knownPeers.set(session.peerId, {
                    peerId: session.peerId,
                    displayName: session.displayName,
                    pairKey: session.pairKey || undefined,
                });
                this.callbacks.onStateChange();
                break;
            }
            case "peer-list": {
                if (Array.isArray(msg.peers)) {
                    for (const p of msg.peers) {
                        if (p && p.peerId && p.peerId !== this.profile.peerId) {
                            this.knownPeers.set(p.peerId, p);
                        }
                    }
                    this.callbacks.onStateChange();
                }
                break;
            }
            case "pair-key": {
                if (msg.pairKey && /^[a-f0-9]{36}$/i.test(msg.pairKey)) {
                    this.adoptPairKey(session, msg.pairKey.toLowerCase());
                }
                break;
            }
            case "history-digest": {
                const remoteUids = Array.isArray(msg.uids) ? msg.uids.slice(0, 200) : [];
                const patch = this.history.buildPatch(remoteUids);
                if (patch.length > 0) {
                    this.sendControl(session, { type: "history-patch", messages: patch });
                }
                break;
            }
            case "history-patch": {
                if (Array.isArray(msg.messages)) {
                    for (const hm of msg.messages.slice(0, 80)) {
                        if (this.history.add(hm)) {
                            this.callbacks.onMessage(hm, true);
                        }
                    }
                }
                break;
            }
            case "ping": {
                this.sendControl(session, { type: "pong", id: msg.id, ts: msg.ts });
                break;
            }
            case "pong": {
                if (msg.id === session.pendingPingId || typeof msg.ts === "number") {
                    session.rttMs = Math.max(0, Date.now() - msg.ts);
                    session.pendingPingId = null;
                    session.missedPings = 0;
                    this.callbacks.onStateChange();
                }
                break;
            }
            case "ice-restart-offer": {
                void this.handleIceRestartOffer(session, msg.sdp);
                break;
            }
            case "ice-restart-answer": {
                void this.handleIceRestartAnswer(session, msg.sdp);
                break;
            }
            case "ice-restart-candidate": {
                void session.pc.addIceCandidate(msg.candidate).catch(() => {});
                break;
            }
            case "mesh-signal": {
                if (msg.targetPeerId === this.profile.peerId) {
                    this.handleIncomingSignal(
                        {
                            type: "signal",
                            roomKey: msg.roomKey,
                            fromPeerId: msg.fromPeerId,
                            toPeerId: msg.targetPeerId,
                            signalType: msg.signalType,
                            payload: msg.payload,
                            ts: Date.now(),
                        },
                        "mesh"
                    );
                } else if (msg.ttl > 0) {
                    // Act as mesh-signal relay for a still-connected third peer
                    const target = this.peers.get(msg.targetPeerId);
                    if (target && target.dc?.readyState === "open") {
                        this.sendControl(target, { ...msg, ttl: msg.ttl - 1 });
                    }
                }
                break;
            }
            case "data-msg": {
                if (msg.message && this.history.add(msg.message)) {
                    this.callbacks.onMessage(msg.message, false);
                    // Propagate to other connected peers in the equal-peer mesh
                    for (const other of this.peers.values()) {
                        if (other.peerId !== session.peerId && other.dc?.readyState === "open") {
                            this.sendControl(other, msg);
                        }
                    }
                }
                break;
            }
            case "file-start": {
                void this.fileTransfer.handleFileStart(msg, session.peerId, session.displayName);
                break;
            }
            case "file-end": {
                void this.fileTransfer.handleFileEnd(msg).then((meta) => {
                    if (meta) this.callbacks.onFileReceived(meta);
                });
                break;
            }
            case "file-cancel": {
                this.fileTransfer.handleFileCancel(msg.transferId);
                break;
            }
        }
    }

    private adoptPairKey(session: PeerSession, pairKey: string): void {
        session.pairKey = pairKey;
        this.signaling.watchRoom(pairKey);
        upsertSavedPairing({
            peerId: session.peerId,
            displayName: session.displayName,
            pairKey,
        });
        this.callbacks.onStateChange();
    }

    private startHeartbeat(session: PeerSession): void {
        this.stopHeartbeat(session);
        session.heartbeatTimer = setInterval(() => {
            if (this.peers.get(session.peerId) !== session) {
                this.stopHeartbeat(session);
                return;
            }
            if (!session.dc || session.dc.readyState !== "open") return;

            if (session.pendingPingId !== null) {
                session.missedPings += 1;
            }

            const inactiveMs = Date.now() - session.lastActivityAt;
            // Heartbeat teardown triggers ONLY after 5 missed pings AND 22 seconds of inactivity
            if (session.missedPings >= HEARTBEAT_MISSED_LIMIT && inactiveMs >= HEARTBEAT_INACTIVITY_MS) {
                this.handleUnexpectedDrop(session, "Heartbeat timeout (5 missed pings / 22s inactive)");
                return;
            }

            const pingId = `p-${Date.now().toString(36)}`;
            session.pendingPingId = pingId;
            session.pendingPingSentAt = Date.now();
            this.sendControl(session, { type: "ping", id: pingId, ts: session.pendingPingSentAt });
            this.callbacks.onStateChange();
        }, HEARTBEAT_INTERVAL_MS);
    }

    private stopHeartbeat(session: PeerSession): void {
        if (session.heartbeatTimer) {
            clearInterval(session.heartbeatTimer);
            session.heartbeatTimer = null;
        }
    }

    private handleTransportStateChange(session: PeerSession): void {
        if (this.peers.get(session.peerId) !== session) return;
        const ice = session.pc.iceConnectionState;
        const conn = session.pc.connectionState;

        if (ice === "connected" || ice === "completed" || conn === "connected") {
            this.clearGraceTimer(session);
            if (session.dc?.readyState === "open") {
                session.phase = "connected";
                session.lastActivityAt = Date.now();
            }
            this.callbacks.onStateChange();
            return;
        }

        if (ice === "disconnected" || conn === "disconnected") {
            this.scheduleGraceWindow(session, GRACE_DISCONNECTED_MS, "disconnected");
            // Glare-free ICE restart: smaller peerId initiates
            if (this.profile.peerId < session.peerId) {
                void this.initiateIceRestart(session);
            }
            this.callbacks.onStateChange();
            return;
        }

        if (ice === "failed" || conn === "failed") {
            this.scheduleGraceWindow(session, GRACE_FAILED_MS, "failed");
            if (this.profile.peerId < session.peerId) {
                void this.initiateIceRestart(session);
            }
            this.callbacks.onStateChange();
        }
    }

    private scheduleGraceWindow(session: PeerSession, windowMs: number, stateLabel: string): void {
        if (session.graceTimer) return;
        session.phase = "reconnecting";
        session.graceDeadlineMs = Date.now() + windowMs;
        session.graceTimer = setTimeout(() => {
            session.graceTimer = null;
            session.graceDeadlineMs = null;
            if (this.peers.get(session.peerId) !== session) return;
            const ice = session.pc.iceConnectionState;
            const conn = session.pc.connectionState;
            if (ice !== "connected" && ice !== "completed" && conn !== "connected") {
                this.handleUnexpectedDrop(session, `ICE ${stateLabel} grace window expired`);
            }
        }, windowMs);
    }

    private clearGraceTimer(session: PeerSession): void {
        if (session.graceTimer) {
            clearTimeout(session.graceTimer);
            session.graceTimer = null;
        }
        session.graceDeadlineMs = null;
    }

    private clearReconnectTimer(session: PeerSession): void {
        if (session.reconnectTimer) {
            clearTimeout(session.reconnectTimer);
            session.reconnectTimer = null;
        }
    }

    /** Glare-free ICE restart: send { iceRestart: true } offer both over open DC and via signaling. */
    private async initiateIceRestart(session: PeerSession): Promise<void> {
        if (session.makingOffer || session.manualDisconnect) return;
        if (this.profile.peerId >= session.peerId) return; // Smaller peerId owns restart initiation
        session.makingOffer = true;
        try {
            const offer = await session.pc.createOffer({ iceRestart: true });
            await session.pc.setLocalDescription(offer);
            const localSdp = session.pc.localDescription;
            if (!localSdp) return;

            if (session.dc && session.dc.readyState === "open") {
                this.sendControl(session, {
                    type: "ice-restart-offer",
                    sdp: localSdp,
                    fromPeerId: this.profile.peerId,
                    pairKey: session.pairKey || undefined,
                });
            }
            if (session.pairKey) {
                await this.signaling.send({
                    roomKey: session.pairKey,
                    fromPeerId: this.profile.peerId,
                    toPeerId: session.peerId,
                    signalType: "offer",
                    payload: localSdp,
                });
            }
        } catch {
            // Reconnect backoff will retry if grace expires
        } finally {
            session.makingOffer = false;
        }
    }

    private async handleIceRestartOffer(session: PeerSession, sdp: RTCSessionDescriptionInit): Promise<void> {
        try {
            await session.pc.setRemoteDescription(sdp);
            const answer = await session.pc.createAnswer();
            await session.pc.setLocalDescription(answer);
            const localSdp = session.pc.localDescription;
            if (!localSdp) return;

            if (session.dc && session.dc.readyState === "open") {
                this.sendControl(session, {
                    type: "ice-restart-answer",
                    sdp: localSdp,
                    fromPeerId: this.profile.peerId,
                    pairKey: session.pairKey || undefined,
                });
            }
            if (session.pairKey) {
                await this.signaling.send({
                    roomKey: session.pairKey,
                    fromPeerId: this.profile.peerId,
                    toPeerId: session.peerId,
                    signalType: "answer",
                    payload: localSdp,
                });
            }
        } catch {
            // Ignore stale restart offer
        }
    }

    private async handleIceRestartAnswer(session: PeerSession, sdp: RTCSessionDescriptionInit): Promise<void> {
        try {
            if (session.pc.signalingState === "have-local-offer") {
                await session.pc.setRemoteDescription(sdp);
            }
        } catch {
            // Ignore mismatched answer
        }
    }

    private handleUnexpectedDrop(session: PeerSession, reason: string): void {
        if (session.manualDisconnect || this.destroyed) return;
        this.stopHeartbeat(session);
        this.clearGraceTimer(session);
        session.phase = "disconnected";
        this.callbacks.onPeerDisconnected(session.peerId, reason);
        this.callbacks.onStateChange();

        if (session.pairKey) {
            this.scheduleReconnect(session);
        }
    }

    private scheduleReconnect(session: PeerSession): void {
        if (session.manualDisconnect || this.destroyed || !session.pairKey) return;
        if (session.reconnectTimer) return;
        if (session.reconnectAttempt >= MAX_RECONNECT_ATTEMPTS) {
            session.phase = "failed";
            this.callbacks.onNotice(`Could not reconnect to ${session.displayName} after ${MAX_RECONNECT_ATTEMPTS} attempts.`, "warn");
            this.callbacks.onStateChange();
            return;
        }

        const idx = Math.min(session.reconnectAttempt, RECONNECT_BACKOFF_MS.length - 1);
        const delayMs = RECONNECT_BACKOFF_MS[idx];
        session.reconnectAttempt += 1;
        session.phase = "reconnecting";
        this.callbacks.onStateChange();

        session.reconnectTimer = setTimeout(() => {
            session.reconnectTimer = null;
            void this.attemptReconnect(session);
        }, delayMs);
    }

    public async reconnectSavedPairing(pairing: LanSavedPairing): Promise<void> {
        this.signaling.watchRoom(pairing.pairKey);
        const existing = this.peers.get(pairing.peerId);
        if (existing) {
            existing.manualDisconnect = false;
            existing.pairKey = pairing.pairKey;
            existing.reconnectAttempt = 0;
            this.clearReconnectTimer(existing);
            await this.attemptReconnect(existing);
            return;
        }

        const pc = this.createPeerConnection();
        const session = this.registerSession(pairing.peerId, pairing.displayName, pc, null, pairing.pairKey);
        session.phase = "reconnecting";
        this.callbacks.onStateChange();
        await this.attemptReconnect(session);
    }

    private async attemptReconnect(session: PeerSession): Promise<void> {
        if (session.manualDisconnect || this.destroyed || !session.pairKey) return;
        if (session.dc?.readyState === "open") return;

        // Send reconnect-request across all 3 fallback signaling paths
        await this.signaling.send({
            roomKey: session.pairKey,
            fromPeerId: this.profile.peerId,
            toPeerId: session.peerId,
            signalType: "reconnect-request",
            payload: { displayName: this.profile.displayName },
        });

        // Smaller peerId proactively sends a fresh offer for glare-free reconnection
        if (this.profile.peerId < session.peerId) {
            try {
                const newPc = this.createPeerConnection();
                const oldPc = session.pc;
                session.pc = newPc;
                try {
                    oldPc.close();
                } catch {
                    // Ignore
                }
                newPc.onicecandidate = (ev) => {
                    if (!ev.candidate || !session.pairKey) return;
                    void this.signaling.send({
                        roomKey: session.pairKey,
                        fromPeerId: this.profile.peerId,
                        toPeerId: session.peerId,
                        signalType: "candidate",
                        payload: ev.candidate.toJSON(),
                    });
                };
                newPc.oniceconnectionstatechange = () => this.handleTransportStateChange(session);
                newPc.onconnectionstatechange = () => this.handleTransportStateChange(session);

                const dc = newPc.createDataChannel(DATA_CHANNEL_NAME, { ordered: true });
                this.attachDataChannel(session, dc);

                const offer = await newPc.createOffer();
                await newPc.setLocalDescription(offer);
                await this.waitForIceGathering(newPc, 2000);
                if (newPc.localDescription) {
                    await this.signaling.send({
                        roomKey: session.pairKey,
                        fromPeerId: this.profile.peerId,
                        toPeerId: session.peerId,
                        signalType: "offer",
                        payload: newPc.localDescription,
                    });
                }
            } catch {
                // Retry on next backoff
            }
        }

        if (session.phase !== "connected") {
            this.scheduleReconnect(session);
        }
    }

    private relaySignalViaMesh(args: SignalSendArgs): boolean {
        let relayed = false;
        for (const peer of this.peers.values()) {
            if (peer.peerId === args.fromPeerId || peer.dc?.readyState !== "open") continue;
            // Relay through any still-connected peer (direct or third-party mesh relay)
            this.sendControl(peer, {
                type: "mesh-signal",
                targetPeerId: args.toPeerId,
                fromPeerId: args.fromPeerId,
                roomKey: args.roomKey,
                signalType: args.signalType,
                payload: args.payload,
                ttl: 2,
            });
            relayed = true;
        }
        return relayed;
    }

    private handleIncomingSignal(msg: LanSignalMessage, _source: "mesh" | "broadcast" | "mailbox"): void {
        if (this.destroyed || msg.toPeerId !== this.profile.peerId) return;
        const pairing = loadSavedPairings().find(
            (p) => p.peerId === msg.fromPeerId && p.pairKey.toLowerCase() === msg.roomKey.toLowerCase()
        );
        let session = this.peers.get(msg.fromPeerId);
        if (!session && pairing) {
            const pc = this.createPeerConnection();
            session = this.registerSession(pairing.peerId, pairing.displayName, pc, null, pairing.pairKey);
        }
        if (!session) return;

        if (msg.signalType === "reconnect-request") {
            if (this.profile.peerId < session.peerId) {
                void this.attemptReconnect(session);
            }
            return;
        }
        if (msg.signalType === "offer") {
            const sdp = msg.payload as RTCSessionDescriptionInit;
            if (!sdp?.sdp) return;
            void this.handleSignaledOffer(session, sdp);
            return;
        }
        if (msg.signalType === "answer") {
            const sdp = msg.payload as RTCSessionDescriptionInit;
            if (!sdp?.sdp) return;
            void this.handleIceRestartAnswer(session, sdp);
            return;
        }
        if (msg.signalType === "candidate") {
            const candidate = msg.payload as RTCIceCandidateInit;
            if (candidate) {
                void session.pc.addIceCandidate(candidate).catch(() => {});
            }
        }
    }

    private async handleSignaledOffer(session: PeerSession, sdp: RTCSessionDescriptionInit): Promise<void> {
        try {
            if (session.pc.connectionState === "closed" || session.pc.connectionState === "failed") {
                const newPc = this.createPeerConnection();
                const oldPc = session.pc;
                session.pc = newPc;
                try {
                    oldPc.close();
                } catch {
                    // Ignore
                }
                newPc.oniceconnectionstatechange = () => this.handleTransportStateChange(session);
                newPc.onconnectionstatechange = () => this.handleTransportStateChange(session);
                newPc.ondatachannel = (ev) => {
                    if (ev.channel.label === DATA_CHANNEL_NAME) {
                        this.attachDataChannel(session, ev.channel);
                    }
                };
            } else if (!session.pc.ondatachannel) {
                session.pc.ondatachannel = (ev) => {
                    if (ev.channel.label === DATA_CHANNEL_NAME) {
                        this.attachDataChannel(session, ev.channel);
                    }
                };
            }

            await session.pc.setRemoteDescription(sdp);
            const answer = await session.pc.createAnswer();
            await session.pc.setLocalDescription(answer);
            await this.waitForIceGathering(session.pc, 2000);
            if (session.pc.localDescription && session.pairKey) {
                await this.signaling.send({
                    roomKey: session.pairKey,
                    fromPeerId: this.profile.peerId,
                    toPeerId: session.peerId,
                    signalType: "answer",
                    payload: session.pc.localDescription,
                });
            }
        } catch {
            // Ignore conflicting offer
        }
    }

    public sendControl(session: PeerSession, msg: LanControlMessage): boolean {
        if (!session.dc || session.dc.readyState !== "open") return false;
        try {
            session.dc.send(JSON.stringify(msg));
            return true;
        } catch {
            return false;
        }
    }

    public broadcastControl(msg: LanControlMessage): number {
        let count = 0;
        for (const s of this.peers.values()) {
            if (this.sendControl(s, msg)) count += 1;
        }
        return count;
    }

    /** Send a UID-tracked chat or chess JSON message to all connected peers & save to history store. */
    public broadcastData(kind: "chat" | "chess", payload: unknown): LanHistoryMessage {
        const message: LanHistoryMessage = {
            uid: generateMessageUid(this.profile.peerId),
            fromPeerId: this.profile.peerId,
            fromName: this.profile.displayName,
            kind,
            payload,
            ts: Date.now(),
        };
        this.history.add(message);
        this.broadcastControl({ type: "data-msg", message });
        return message;
    }

    public sendFile(file: File): boolean {
        const target = Array.from(this.peers.values()).find((s) => s.dc?.readyState === "open");
        if (!target || !target.dc) return false;
        this.fileTransfer.enqueueSend(
            target.dc,
            file,
            this.profile.peerId,
            this.profile.displayName,
            (msg) => this.sendControl(target, msg)
        );
        return true;
    }

    public closePeer(peerId: string, manual = true): void {
        const session = this.peers.get(peerId);
        if (!session) return;
        session.manualDisconnect = manual;
        this.stopHeartbeat(session);
        this.clearGraceTimer(session);
        this.clearReconnectTimer(session);
        try {
            session.dc?.close();
        } catch {
            // Ignore
        }
        try {
            session.pc.close();
        } catch {
            // Ignore
        }
        this.peers.delete(peerId);
        if (manual) {
            this.callbacks.onPeerDisconnected(peerId, "Disconnected by user");
        }
        this.callbacks.onStateChange();
    }

    public disconnectAll(): void {
        this.cancelPendingOffer();
        for (const peerId of Array.from(this.peers.keys())) {
            this.closePeer(peerId, true);
        }
    }

    public destroy(): void {
        this.destroyed = true;
        this.disconnectAll();
        this.signaling.destroy();
    }
}
