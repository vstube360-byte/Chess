import { generateRandomHex } from "./codec.js";
import { LanBlockFileWriter, readSavedLanFile } from "./file_storage.js";
import type { LanControlMessage, LanFileMeta } from "./types.js";

export const FILE_CHUNK_SIZE = 16 * 1024; // 16 KB payload per frame
export const FILE_SEQ_HEADER_BYTES = 4; // 4-byte big-endian sequence number
export const BUFFER_HIGH_WATER = 128 * 1024; // 128 KB
export const BUFFER_LOW_WATER = 32 * 1024; // 32 KB

interface ActiveReceiveState {
    meta: LanFileMeta;
    writer: LanBlockFileWriter;
    expectedSeq: number;
}

export class LanFileTransferManager {
    private transfers: LanFileMeta[] = [];
    private activeReceive: ActiveReceiveState | null = null;
    private sendChain: Promise<void> = Promise.resolve();
    private cancelledIds = new Set<string>();
    private onUpdate: (transfers: LanFileMeta[]) => void;

    constructor(onUpdate: (transfers: LanFileMeta[]) => void) {
        this.onUpdate = onUpdate;
    }

    public getTransfers(): LanFileMeta[] {
        return [...this.transfers];
    }

    private emit(): void {
        this.onUpdate([...this.transfers]);
    }

    public cancel(transferId: string, sendControl?: (msg: LanControlMessage) => boolean): void {
        this.cancelledIds.add(transferId);
        const rec = this.transfers.find((t) => t.transferId === transferId);
        if (rec && (rec.status === "pending" || rec.status === "active")) {
            rec.status = "cancelled";
        }
        if (this.activeReceive && this.activeReceive.meta.transferId === transferId) {
            void this.activeReceive.writer.abort();
            this.activeReceive = null;
        }
        sendControl?.({ type: "file-cancel", transferId });
        this.emit();
    }

    public enqueueSend(
        dc: RTCDataChannel,
        file: File,
        localPeerId: string,
        localName: string,
        sendControl: (msg: LanControlMessage) => boolean
    ): string {
        const transferId = `ft-${generateRandomHex(6)}`;
        const totalChunks = Math.ceil(file.size / FILE_CHUNK_SIZE);
        const meta: LanFileMeta = {
            transferId,
            name: file.name || "shared-file",
            size: file.size,
            mime: file.type || "application/octet-stream",
            totalChunks,
            fromPeerId: localPeerId,
            fromName: localName,
            direction: "send",
            progressBytes: 0,
            status: "pending",
        };
        this.transfers.unshift(meta);
        if (this.transfers.length > 24) this.transfers.pop();
        this.emit();

        this.sendChain = this.sendChain
            .then(() => this.performSend(dc, file, meta, sendControl))
            .catch(() => {
                meta.status = "failed";
                this.emit();
            });

        return transferId;
    }

    private waitForLowWater(dc: RTCDataChannel): Promise<void> {
        if (dc.readyState !== "open") {
            return Promise.reject(new Error("DataChannel closed during file transfer."));
        }
        if (dc.bufferedAmount <= BUFFER_HIGH_WATER) {
            return Promise.resolve();
        }
        try {
            dc.bufferedAmountLowThreshold = BUFFER_LOW_WATER;
        } catch {
            // Some browsers ignore dynamic updates
        }

        return new Promise((resolve, reject) => {
            let settled = false;
            const cleanup = () => {
                dc.removeEventListener("bufferedamountlow", onLow);
                dc.removeEventListener("close", onClose);
                clearInterval(poll);
            };
            const finish = () => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve();
            };
            const onLow = () => {
                if (dc.bufferedAmount <= BUFFER_LOW_WATER) finish();
            };
            const onClose = () => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(new Error("DataChannel closed"));
            };
            const poll = setInterval(() => {
                if (dc.readyState !== "open") {
                    onClose();
                } else if (dc.bufferedAmount <= BUFFER_LOW_WATER) {
                    finish();
                }
            }, 25);

            dc.addEventListener("bufferedamountlow", onLow);
            dc.addEventListener("close", onClose);
        });
    }

    private async performSend(
        dc: RTCDataChannel,
        file: File,
        meta: LanFileMeta,
        sendControl: (msg: LanControlMessage) => boolean
    ): Promise<void> {
        if (this.cancelledIds.has(meta.transferId)) {
            meta.status = "cancelled";
            this.emit();
            return;
        }
        if (dc.readyState !== "open") {
            meta.status = "failed";
            this.emit();
            return;
        }

        try {
            dc.bufferedAmountLowThreshold = BUFFER_LOW_WATER;
        } catch {
            // Ignore
        }

        meta.status = "active";
        sendControl({
            type: "file-start",
            transferId: meta.transferId,
            name: meta.name,
            size: meta.size,
            mime: meta.mime,
            totalChunks: meta.totalChunks,
        });
        this.emit();

        for (let seq = 0; seq < meta.totalChunks; seq++) {
            if (this.cancelledIds.has(meta.transferId)) {
                sendControl({ type: "file-cancel", transferId: meta.transferId });
                meta.status = "cancelled";
                this.emit();
                return;
            }
            if (dc.readyState !== "open") {
                meta.status = "failed";
                this.emit();
                return;
            }

            await this.waitForLowWater(dc);

            const start = seq * FILE_CHUNK_SIZE;
            const end = Math.min(file.size, start + FILE_CHUNK_SIZE);
            const sliceBuf = new Uint8Array(await file.slice(start, end).arrayBuffer());

            const frame = new Uint8Array(FILE_SEQ_HEADER_BYTES + sliceBuf.byteLength);
            const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
            view.setUint32(0, seq, false); // 4-byte big-endian sequence number
            frame.set(sliceBuf, FILE_SEQ_HEADER_BYTES);

            dc.send(frame);
            meta.progressBytes = end;
            if (seq % 4 === 0 || end === file.size) {
                this.emit();
            }
        }

        sendControl({
            type: "file-end",
            transferId: meta.transferId,
            totalChunks: meta.totalChunks,
        });
        meta.status = "completed";
        meta.completedAt = Date.now();
        this.emit();
    }

    public async handleFileStart(
        msg: Extract<LanControlMessage, { type: "file-start" }>,
        fromPeerId: string,
        fromName: string
    ): Promise<void> {
        if (this.activeReceive) {
            await this.activeReceive.writer.abort();
            this.activeReceive = null;
        }

        const writer = new LanBlockFileWriter(msg.transferId, msg.name, msg.mime);
        const backend = await writer.init();

        const meta: LanFileMeta = {
            transferId: msg.transferId,
            name: msg.name,
            size: msg.size,
            mime: msg.mime || "application/octet-stream",
            totalChunks: msg.totalChunks,
            fromPeerId,
            fromName,
            direction: "receive",
            storageBackend: backend,
            progressBytes: 0,
            status: "active",
        };
        this.activeReceive = { meta, writer, expectedSeq: 0 };
        this.transfers.unshift(meta);
        if (this.transfers.length > 24) this.transfers.pop();
        this.emit();
    }

    public async handleBinaryChunk(buffer: ArrayBuffer): Promise<void> {
        const active = this.activeReceive;
        if (!active || buffer.byteLength < FILE_SEQ_HEADER_BYTES) return;

        const view = new DataView(buffer);
        const seq = view.getUint32(0, false); // 4-byte big-endian sequence number
        if (seq !== active.expectedSeq) {
            // Ordered RTCDataChannel preserves sequence; skip duplicate or flag out-of-order
            if (seq < active.expectedSeq) return;
        }
        active.expectedSeq = seq + 1;

        const payload = new Uint8Array(buffer.slice(FILE_SEQ_HEADER_BYTES));
        await active.writer.appendChunk(payload);
        active.meta.progressBytes += payload.byteLength;
        if (seq % 8 === 0 || active.meta.progressBytes >= active.meta.size) {
            this.emit();
        }
    }

    public async handleFileEnd(msg: Extract<LanControlMessage, { type: "file-end" }>): Promise<LanFileMeta | null> {
        const active = this.activeReceive;
        if (!active || active.meta.transferId !== msg.transferId) return null;

        const result = await active.writer.finalize();
        active.meta.storageBackend = result.backend;
        active.meta.savedKey = result.savedKey;
        active.meta.progressBytes = result.size;
        active.meta.status = "completed";
        active.meta.completedAt = Date.now();
        this.activeReceive = null;
        this.emit();
        return active.meta;
    }

    public handleFileCancel(transferId: string): void {
        if (this.activeReceive && this.activeReceive.meta.transferId === transferId) {
            this.activeReceive.meta.status = "cancelled";
            void this.activeReceive.writer.abort();
            this.activeReceive = null;
            this.emit();
        } else {
            const rec = this.transfers.find((t) => t.transferId === transferId);
            if (rec) {
                rec.status = "cancelled";
                this.emit();
            }
        }
    }

    public async downloadTransfer(meta: LanFileMeta): Promise<void> {
        if (!meta.savedKey || !meta.storageBackend) return;
        const blob = await readSavedLanFile(meta.savedKey, meta.storageBackend, meta.mime);
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = meta.name || "shared-file";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    public async readTransferText(meta: LanFileMeta): Promise<string | null> {
        if (!meta.savedKey || !meta.storageBackend) return null;
        const blob = await readSavedLanFile(meta.savedKey, meta.storageBackend, meta.mime);
        if (!blob) return null;
        return await blob.text();
    }
}
