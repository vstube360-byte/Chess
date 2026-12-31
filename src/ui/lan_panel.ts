import { decodeQrFromCanvas, decodeQrFromImageFile, renderQrInto } from "../lan/codec.js";
import type { WebChessGame } from "./web_chess_game.js";

function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function healthColorClass(phase: string, rttMs: number | null): string {
    if (phase === "connected") {
        if (rttMs === null || rttMs < 80) return "lan-dot-ok";
        if (rttMs < 250) return "lan-dot-warn";
        return "lan-dot-bad";
    }
    if (phase === "reconnecting" || phase === "connecting" || phase === "gathering") {
        return "lan-dot-warn";
    }
    return "lan-dot-bad";
}

export class LanPanelUI {
    private controller: WebChessGame;
    private scannerStream: MediaStream | null = null;
    private scannerTimer: ReturnType<typeof setInterval> | null = null;
    private scannerTarget: "offer" | "answer" | null = null;
    private activeQrPayload = "";

    constructor(controller: WebChessGame) {
        this.controller = controller;
        controller.lanController.setUIRenderer(() => this.render());
        this.bindEvents();
        this.render();
    }

    public openModal(): void {
        const modal = document.getElementById("modal-lan-bridge");
        if (!modal) return;
        modal.style.display = "flex";
        this.render();
    }

    public closeModal(): void {
        this.stopScanner();
        const modal = document.getElementById("modal-lan-bridge");
        if (modal) modal.style.display = "none";
    }

    private bindEvents(): void {
        document.getElementById("btn-lan-open-modal")?.addEventListener("click", () => this.openModal());
        document.getElementById("btn-lan-modal-close")?.addEventListener("click", () => this.closeModal());

        const modal = document.getElementById("modal-lan-bridge");
        modal?.addEventListener("click", (e) => {
            if (e.target === modal) this.closeModal();
        });

        const nameInput = document.getElementById("input-lan-name") as HTMLInputElement | null;
        if (nameInput) {
            nameInput.value = this.controller.lanController.bridge.profile.displayName;
            nameInput.addEventListener("change", () => {
                this.controller.lanController.bridge.setDisplayName(nameInput.value);
            });
        }

        // Start / Match / Disconnect buttons in sidebar
        document.getElementById("btn-lan-new-white")?.addEventListener("click", () => {
            this.controller.lanController.startNewLanMatch("w");
        });
        document.getElementById("btn-lan-new-black")?.addEventListener("click", () => {
            this.controller.lanController.startNewLanMatch("b");
        });
        document.getElementById("btn-lan-new-random")?.addEventListener("click", () => {
            this.controller.lanController.startNewLanMatch("random");
        });
        document.getElementById("btn-lan-disconnect")?.addEventListener("click", () => {
            void this.controller.lanController.disconnect();
        });

        // Undo request accept / decline buttons
        document.getElementById("btn-lan-undo-accept")?.addEventListener("click", () => {
            this.controller.lanController.respondUndoRequest(true);
        });
        document.getElementById("btn-lan-undo-decline")?.addEventListener("click", () => {
            this.controller.lanController.respondUndoRequest(false);
        });

        // Mobile Keep-Alive toggles
        document.getElementById("btn-lan-wakelock")?.addEventListener("click", async () => {
            const next = !this.controller.lanController.keepAliveStatus.wakeLockActive;
            await this.controller.lanController.keepAlive.setWakeLock(next);
        });
        document.getElementById("btn-lan-audio")?.addEventListener("click", async () => {
            await this.controller.lanController.keepAlive.toggleSilentAudio();
        });
        document.getElementById("btn-lan-pip")?.addEventListener("click", async () => {
            await this.controller.lanController.keepAlive.togglePipMiniplayer();
        });

        // Chat
        const chatForm = document.getElementById("lan-chat-form");
        const chatInput = document.getElementById("input-lan-chat") as HTMLInputElement | null;
        chatForm?.addEventListener("submit", (e) => {
            e.preventDefault();
            if (!chatInput) return;
            if (this.controller.lanController.sendChat(chatInput.value)) {
                chatInput.value = "";
            }
        });

        // File Transfer
        const fileInput = document.getElementById("input-lan-file") as HTMLInputElement | null;
        document.getElementById("btn-lan-send-file")?.addEventListener("click", () => {
            fileInput?.click();
        });
        fileInput?.addEventListener("change", () => {
            const file = fileInput.files?.[0];
            if (!file) return;
            const sent = this.controller.lanController.bridge.sendFile(file);
            if (!sent) {
                this.controller.lanController.setNotice("Connect to a peer before sending a file.", "warn");
            }
            fileInput.value = "";
        });

        // Modal step 1: Create Offer QR (Initiator)
        document.getElementById("btn-lan-create-offer")?.addEventListener("click", async () => {
            await this.handleCreateOffer();
        });
        document.getElementById("btn-lan-copy-code")?.addEventListener("click", () => {
            if (!this.activeQrPayload) return;
            navigator.clipboard.writeText(this.activeQrPayload).then(() => {
                this.setModalStatus("Copied QR payload to clipboard.", "ok");
            }).catch(() => {});
        });

        // Modal step 2: Apply Offer -> Create Answer QR (Responder)
        document.getElementById("btn-lan-apply-offer")?.addEventListener("click", async () => {
            const input = document.getElementById("input-lan-paste-offer") as HTMLTextAreaElement | null;
            if (!input || !input.value.trim()) {
                this.setModalStatus("Paste or scan an Offer code first.", "warn");
                return;
            }
            await this.handleAcceptOffer(input.value);
        });

        // Modal step 3: Apply Answer to complete handshake (Initiator)
        document.getElementById("btn-lan-apply-answer")?.addEventListener("click", async () => {
            const input = document.getElementById("input-lan-paste-answer") as HTMLTextAreaElement | null;
            if (!input || !input.value.trim()) {
                this.setModalStatus("Paste or scan an Answer code first.", "warn");
                return;
            }
            await this.handleAcceptAnswer(input.value);
        });

        // Live Camera QR scanners
        document.getElementById("btn-lan-scan-offer")?.addEventListener("click", () => {
            void this.startScanner("offer");
        });
        document.getElementById("btn-lan-scan-answer")?.addEventListener("click", () => {
            void this.startScanner("answer");
        });
        document.getElementById("btn-lan-stop-scan")?.addEventListener("click", () => {
            this.stopScanner();
        });

        // Upload QR image files
        const uploadOffer = document.getElementById("input-lan-upload-offer") as HTMLInputElement | null;
        document.getElementById("btn-lan-upload-offer")?.addEventListener("click", () => uploadOffer?.click());
        uploadOffer?.addEventListener("change", async () => {
            const f = uploadOffer.files?.[0];
            if (!f) return;
            await this.handleImageUpload(f, "offer");
            uploadOffer.value = "";
        });

        const uploadAnswer = document.getElementById("input-lan-upload-answer") as HTMLInputElement | null;
        document.getElementById("btn-lan-upload-answer")?.addEventListener("click", () => uploadAnswer?.click());
        uploadAnswer?.addEventListener("change", async () => {
            const f = uploadAnswer.files?.[0];
            if (!f) return;
            await this.handleImageUpload(f, "answer");
            uploadAnswer.value = "";
        });
    }

    private setModalStatus(text: string, tone: "info" | "ok" | "warn" | "error" = "info"): void {
        const el = document.getElementById("lan-modal-status");
        if (!el) return;
        el.textContent = text;
        el.className = `lan-modal-status tone-${tone}`;
    }

    private showQrPayload(payload: string, label: string, compressed: boolean, bytes: number): void {
        this.activeQrPayload = payload;
        const section = document.getElementById("lan-qr-display-section");
        const container = document.getElementById("lan-qr-container");
        const codeBox = document.getElementById("input-lan-generated-code") as HTMLTextAreaElement | null;
        const meta = document.getElementById("lan-qr-meta");

        if (section) section.style.display = "flex";
        if (container) renderQrInto(container, payload);
        if (codeBox) codeBox.value = payload;
        if (meta) {
            const tag = compressed ? "LB1:Z (zlib L9)" : "LB1:R (raw)";
            meta.textContent = `${label} · ${tag} · ${bytes} chars`;
        }
    }

    private async handleCreateOffer(): Promise<void> {
        this.setModalStatus("Gathering local Wi-Fi ICE candidates (up to 4s)...", "info");
        try {
            const encoded = await this.controller.lanController.bridge.createOffer();
            this.showQrPayload(encoded.raw, "Offer QR — Scan on Device 2", encoded.compressed, encoded.bytes);
            this.setModalStatus("Offer ready. Have the second device scan or paste it, then enter their Answer below.", "ok");
        } catch (err) {
            this.setModalStatus(err instanceof Error ? err.message : "Failed to create Offer QR.", "error");
        }
    }

    private async handleAcceptOffer(raw: string): Promise<void> {
        this.setModalStatus("Creating Answer and gathering local ICE candidates (up to 4s)...", "info");
        try {
            const { answer, displayName } = await this.controller.lanController.bridge.acceptOfferAndCreateAnswer(raw);
            this.showQrPayload(answer.raw, `Answer QR for ${displayName}`, answer.compressed, answer.bytes);
            this.setModalStatus(`Answer ready! Show or send this Answer QR back to ${displayName}.`, "ok");
        } catch (err) {
            this.setModalStatus(err instanceof Error ? err.message : "Could not process Offer code.", "error");
        }
    }

    private async handleAcceptAnswer(raw: string): Promise<void> {
        this.setModalStatus("Completing direct peer-to-peer handshake...", "info");
        try {
            const { displayName } = await this.controller.lanController.bridge.acceptAnswer(raw);
            this.setModalStatus(`Handshake sent to ${displayName}. Opening local-sync channel...`, "ok");
        } catch (err) {
            this.setModalStatus(err instanceof Error ? err.message : "Could not process Answer code.", "error");
        }
    }

    private async handleImageUpload(file: File, target: "offer" | "answer"): Promise<void> {
        this.setModalStatus("Reading QR code from image...", "info");
        try {
            const decoded = await decodeQrFromImageFile(file);
            if (target === "offer") {
                const input = document.getElementById("input-lan-paste-offer") as HTMLTextAreaElement | null;
                if (input) input.value = decoded;
                await this.handleAcceptOffer(decoded);
            } else {
                const input = document.getElementById("input-lan-paste-answer") as HTMLTextAreaElement | null;
                if (input) input.value = decoded;
                await this.handleAcceptAnswer(decoded);
            }
        } catch (err) {
            this.setModalStatus(err instanceof Error ? err.message : "Image QR scan failed.", "error");
        }
    }

    private async startScanner(target: "offer" | "answer"): Promise<void> {
        this.stopScanner();
        if (!navigator.mediaDevices?.getUserMedia) {
            this.setModalStatus("Camera unavailable — upload an image or paste the code.", "warn");
            return;
        }
        const box = document.getElementById("lan-scanner-box");
        const video = document.getElementById("lan-scanner-video") as HTMLVideoElement | null;
        if (!box || !video) return;

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: "environment" },
                audio: false,
            });
            this.scannerStream = stream;
            this.scannerTarget = target;
            video.srcObject = stream;
            box.style.display = "flex";
            await video.play();

            const canvas = document.createElement("canvas");
            this.scannerTimer = setInterval(async () => {
                if (!this.scannerStream || video.readyState < 2) return;
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
                const ctx = canvas.getContext("2d", { willReadFrequently: true });
                if (!ctx) return;
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const raw = await decodeQrFromCanvas(canvas);
                if (raw && (raw.startsWith("LB1:Z:") || raw.startsWith("LB1:R:"))) {
                    const kind = this.scannerTarget;
                    this.stopScanner();
                    if (kind === "offer") {
                        const input = document.getElementById("input-lan-paste-offer") as HTMLTextAreaElement | null;
                        if (input) input.value = raw;
                        await this.handleAcceptOffer(raw);
                    } else if (kind === "answer") {
                        const input = document.getElementById("input-lan-paste-answer") as HTMLTextAreaElement | null;
                        if (input) input.value = raw;
                        await this.handleAcceptAnswer(raw);
                    }
                }
            }, 350);
        } catch {
            this.setModalStatus("Camera permission denied — upload a QR screenshot or paste the code.", "warn");
        }
    }

    private stopScanner(): void {
        if (this.scannerTimer) {
            clearInterval(this.scannerTimer);
            this.scannerTimer = null;
        }
        if (this.scannerStream) {
            for (const track of this.scannerStream.getTracks()) track.stop();
            this.scannerStream = null;
        }
        this.scannerTarget = null;
        const box = document.getElementById("lan-scanner-box");
        if (box) box.style.display = "none";
    }

    public render(): void {
        const lan = this.controller.lanController;
        const peers = lan.bridge.getPeerSnapshots();
        const connected = lan.bridge.getConnectedPeers();
        const primary = connected[0] || peers[0] || null;

        // Sidebar health badge
        const badgeDot = document.getElementById("lan-health-dot");
        const badgeText = document.getElementById("lan-health-label");
        if (badgeDot) {
            badgeDot.className = `lan-health-dot ${primary ? healthColorClass(primary.phase, primary.rttMs) : "lan-dot-idle"}`;
        }
        if (badgeText) {
            if (connected.length > 0) {
                const rtt = primary?.rttMs !== null && primary?.rttMs !== undefined ? `${primary.rttMs}ms` : "LAN";
                badgeText.textContent = `${connected.length} Peer${connected.length > 1 ? "s" : ""} · ${rtt}`;
            } else if (primary?.phase === "reconnecting") {
                badgeText.textContent = `Retry ${primary.reconnectAttempt}/12`;
            } else {
                badgeText.textContent = "Offline";
            }
        }

        // Peer ID display
        const idEl = document.getElementById("lan-local-id");
        if (idEl) idEl.textContent = lan.bridge.profile.peerId;

        // Notice bar
        const noticeEl = document.getElementById("lan-notice");
        if (noticeEl) {
            if (lan.lastNotice) {
                noticeEl.textContent = lan.lastNotice.text;
                noticeEl.className = `lan-notice tone-${lan.lastNotice.tone}`;
                noticeEl.style.display = "block";
            } else {
                noticeEl.style.display = "none";
            }
        }

        // Undo request banner
        const undoBanner = document.getElementById("lan-undo-banner");
        const undoText = document.getElementById("lan-undo-banner-text");
        if (undoBanner) {
            undoBanner.style.display = lan.pendingUndoFromPeer ? "flex" : "none";
            if (undoText && lan.pendingUndoFromPeer) {
                undoText.textContent = `${lan.pendingUndoFromPeer.peerId} asks to undo`;
            }
        }

        // Connected peer list (sidebar + modal)
        const peersList = document.getElementById("lan-peers-list");
        if (peersList) {
            peersList.textContent = "";
            if (peers.length === 0) {
                const empty = document.createElement("div");
                empty.className = "lan-empty-hint";
                empty.textContent = "No peers yet. Tap Connect / QR to pair over Wi-Fi.";
                peersList.appendChild(empty);
            } else {
                for (const p of peers) {
                    const row = document.createElement("div");
                    row.className = "lan-peer-row";

                    const left = document.createElement("div");
                    left.className = "lan-peer-left";
                    const dot = document.createElement("span");
                    dot.className = `lan-health-dot ${healthColorClass(p.phase, p.rttMs)}`;
                    const name = document.createElement("span");
                    name.className = "lan-peer-name";
                    name.textContent = p.displayName;
                    left.appendChild(dot);
                    left.appendChild(name);

                    const meta = document.createElement("span");
                    meta.className = "lan-peer-meta";
                    const rttPart = p.rttMs !== null ? `${p.rttMs}ms` : p.phase;
                    const keyPart = p.pairKey ? ` · ${p.pairKey.slice(0, 6)}` : "";
                    meta.textContent = `${rttPart}${keyPart}`;

                    row.appendChild(left);
                    row.appendChild(meta);
                    peersList.appendChild(row);
                }
            }
        }

        // Saved Pairings (modal)
        const pairingsEl = document.getElementById("lan-saved-pairings");
        if (pairingsEl) {
            pairingsEl.textContent = "";
            const saved = lan.bridge.getSavedPairings();
            if (saved.length === 0) {
                const empty = document.createElement("div");
                empty.className = "lan-empty-hint";
                empty.textContent = "No saved pairings yet. Pair once via QR to save a 36-char key.";
                pairingsEl.appendChild(empty);
            } else {
                for (const item of saved) {
                    const row = document.createElement("div");
                    row.className = "lan-pairing-row";

                    const info = document.createElement("div");
                    info.className = "lan-pairing-info";
                    const title = document.createElement("div");
                    title.className = "lan-pairing-name";
                    title.textContent = item.displayName;
                    const keyEl = document.createElement("div");
                    keyEl.className = "lan-pairing-key";
                    keyEl.textContent = `key ${item.pairKey.slice(0, 10)}…${item.pairKey.slice(-6)}`;
                    info.appendChild(title);
                    info.appendChild(keyEl);

                    const actions = document.createElement("div");
                    actions.className = "lan-pairing-actions";

                    const recBtn = document.createElement("button");
                    recBtn.type = "button";
                    recBtn.className = "mini-btn";
                    recBtn.textContent = "Reconnect";
                    recBtn.addEventListener("click", () => {
                        void lan.bridge.reconnectSavedPairing(item);
                        this.setModalStatus(`Sending reconnect-request to ${item.displayName}...`, "info");
                    });

                    const delBtn = document.createElement("button");
                    delBtn.type = "button";
                    delBtn.className = "mini-btn";
                    delBtn.textContent = "Forget";
                    delBtn.addEventListener("click", () => {
                        lan.bridge.forgetPairing(item.peerId);
                    });

                    actions.appendChild(recBtn);
                    actions.appendChild(delBtn);
                    row.appendChild(info);
                    row.appendChild(actions);
                    pairingsEl.appendChild(row);
                }
            }
        }

        // Chat log (safe textContent binding)
        const chatEl = document.getElementById("lan-chat-log");
        if (chatEl) {
            chatEl.textContent = "";
            for (const m of lan.chatMessages.slice(-25)) {
                const line = document.createElement("div");
                line.className = `lan-chat-line ${m.isSelf ? "self" : "peer"}`;
                const sender = document.createElement("strong");
                sender.textContent = m.isSelf ? "You: " : `${m.fromName}: `;
                const body = document.createElement("span");
                body.textContent = m.text;
                line.appendChild(sender);
                line.appendChild(body);
                chatEl.appendChild(line);
            }
            chatEl.scrollTop = chatEl.scrollHeight;
        }

        // Files list
        const filesEl = document.getElementById("lan-files-list");
        if (filesEl) {
            filesEl.textContent = "";
            for (const f of lan.files.slice(0, 6)) {
                const row = document.createElement("div");
                row.className = "lan-file-row";
                const info = document.createElement("span");
                info.className = "lan-file-name";
                const pct = f.size > 0 ? Math.min(100, Math.round((f.progressBytes / f.size) * 100)) : 100;
                const backend = f.storageBackend ? ` · ${f.storageBackend.toUpperCase()}` : "";
                info.textContent = `${f.direction === "send" ? "↑" : "↓"} ${f.name} (${formatBytes(f.size)}${backend}) ${f.status === "completed" ? "✓" : `${pct}%`}`;
                row.appendChild(info);

                if (f.direction === "receive" && f.status === "completed") {
                    const dlBtn = document.createElement("button");
                    dlBtn.type = "button";
                    dlBtn.className = "mini-btn";
                    dlBtn.textContent = "Save";
                    dlBtn.addEventListener("click", () => {
                        void lan.bridge.fileTransfer.downloadTransfer(f);
                    });
                    row.appendChild(dlBtn);

                    if (/\.(fen|txt)$/i.test(f.name)) {
                        const loadBtn = document.createElement("button");
                        loadBtn.type = "button";
                        loadBtn.className = "mini-btn";
                        loadBtn.textContent = "Load";
                        loadBtn.addEventListener("click", async () => {
                            const txt = await lan.bridge.fileTransfer.readTransferText(f);
                            if (txt && this.controller.loadCustomFEN(txt.trim())) {
                                lan.setNotice(`Loaded FEN from ${f.name}`, "ok");
                            }
                        });
                        row.appendChild(loadBtn);
                    }
                }
                filesEl.appendChild(row);
            }
        }

        // Keep-alive toggle buttons
        document.getElementById("btn-lan-wakelock")?.classList.toggle("active-btn", lan.keepAliveStatus.wakeLockActive);
        document.getElementById("btn-lan-audio")?.classList.toggle("active-btn", lan.keepAliveStatus.audioActive);
        document.getElementById("btn-lan-pip")?.classList.toggle("active-btn", lan.keepAliveStatus.pipActive);

        // Toggle match buttons when connected
        const hasPeer = connected.length > 0;
        const disconnectBtn = document.getElementById("btn-lan-disconnect") as HTMLButtonElement | null;
        if (disconnectBtn) disconnectBtn.disabled = peers.length === 0;
        ["btn-lan-new-white", "btn-lan-new-black", "btn-lan-new-random"].forEach((id) => {
            const btn = document.getElementById(id) as HTMLButtonElement | null;
            if (btn) btn.disabled = !hasPeer;
        });
    }
}
