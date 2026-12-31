export interface LanPeerProfile {
    peerId: string;
    displayName: string;
    appVersion: string;
    ts: number;
}

export interface LanSavedPairing {
    peerId: string;
    displayName: string;
    pairKey: string; // 36-char lowercase hex (18 random bytes)
    lastSeen: number;
    createdAt: number;
}

export interface LanPeerSummary {
    peerId: string;
    displayName: string;
    pairKey?: string;
}

export type LanSignalType = "reconnect-request" | "offer" | "answer" | "candidate";

export interface LanSignalMessage {
    type: "signal";
    roomKey: string;
    fromPeerId: string;
    toPeerId: string;
    signalType: LanSignalType;
    payload: unknown;
    ts: number;
}

export type LanConnectionPhase =
    | "idle"
    | "gathering"
    | "awaiting-answer"
    | "connecting"
    | "connected"
    | "reconnecting"
    | "disconnected"
    | "failed";

export interface LanHealthSnapshot {
    peerId: string;
    displayName: string;
    phase: LanConnectionPhase;
    iceState: RTCIceConnectionState | "none";
    connState: RTCPeerConnectionState | "none";
    rttMs: number | null;
    missedPings: number;
    lastActivityAt: number;
    reconnectAttempt: number;
    pairKey: string | null;
    graceDeadlineMs: number | null;
}

export interface LanHistoryMessage {
    uid: string;
    fromPeerId: string;
    fromName: string;
    kind: "chat" | "chess";
    payload: unknown;
    ts: number;
}

export interface LanFileMeta {
    transferId: string;
    name: string;
    size: number;
    mime: string;
    totalChunks: number;
    fromPeerId: string;
    fromName: string;
    direction: "send" | "receive";
    storageBackend?: "opfs" | "indexeddb";
    progressBytes: number;
    status: "pending" | "active" | "completed" | "failed" | "cancelled";
    savedKey?: string;
    completedAt?: number;
}

export interface LanChessMovePayload {
    gameId: string;
    ply: number;
    from: { i: number; j: number };
    to: { i: number; j: number };
    promotion?: string;
    fen: string;
    san: string;
    whiteTime: number;
    blackTime: number;
}

export interface LanChessNewGamePayload {
    gameId: string;
    whitePeerId: string;
    blackPeerId: string;
    initialSeconds: number;
    incrementSeconds: number;
    startFen: string;
}

export interface LanChessSyncStatePayload {
    gameId: string;
    whitePeerId: string;
    blackPeerId: string;
    fen: string;
    moveHistory: string[];
    ply: number;
    state: string;
    whiteTime: number;
    blackTime: number;
    initialSeconds: number;
    incrementSeconds: number;
}

export type LanChessEvent =
    | { event: "new-game"; data: LanChessNewGamePayload }
    | { event: "move"; data: LanChessMovePayload }
    | { event: "sync-state"; data: LanChessSyncStatePayload }
    | { event: "draw-offer"; gameId: string }
    | { event: "draw-accept"; gameId: string }
    | { event: "draw-decline"; gameId: string }
    | { event: "resign"; gameId: string; colour: "w" | "b" }
    | { event: "undo-request"; gameId: string; ply: number }
    | { event: "undo-accept"; gameId: string; ply: number }
    | { event: "undo-decline"; gameId: string };

export interface LanEncodedPayload {
    raw: string;
    compressed: boolean;
    bytes: number;
}

export interface LanDecodedSignal {
    type: "offer" | "answer";
    sdp: string;
    peerId: string;
    displayName: string;
    pairKey?: string;
}

export type LanControlMessage =
    | { type: "peer-hello"; profile: LanPeerProfile; pairKey?: string }
    | { type: "peer-list"; peers: LanPeerSummary[] }
    | { type: "pair-key"; pairKey: string; fromPeerId: string }
    | { type: "history-digest"; uids: string[] }
    | { type: "history-patch"; messages: LanHistoryMessage[] }
    | { type: "ping"; id: string; ts: number }
    | { type: "pong"; id: string; ts: number }
    | { type: "ice-restart-offer"; sdp: RTCSessionDescriptionInit; fromPeerId: string; pairKey?: string }
    | { type: "ice-restart-answer"; sdp: RTCSessionDescriptionInit; fromPeerId: string; pairKey?: string }
    | { type: "ice-restart-candidate"; candidate: RTCIceCandidateInit; fromPeerId: string; pairKey?: string }
    | {
        type: "mesh-signal";
        targetPeerId: string;
        fromPeerId: string;
        roomKey: string;
        signalType: LanSignalType;
        payload: unknown;
        ttl: number;
    }
    | { type: "data-msg"; message: LanHistoryMessage }
    | {
        type: "file-start";
        transferId: string;
        name: string;
        size: number;
        mime: string;
        totalChunks: number;
    }
    | { type: "file-end"; transferId: string; totalChunks: number }
    | { type: "file-cancel"; transferId: string };
