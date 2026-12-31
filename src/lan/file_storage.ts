/**
 * Coalescing block storage for received LanBridge files.
 * Buffers incoming 16 KB chunks into 1 MB blocks before writing to OPFS
 * (Origin Private File System) when supported, falling back to IndexedDB.
 */

export const COALESCE_BLOCK_BYTES = 1024 * 1024; // 1 MB
const IDB_NAME = "lanbridge_files_v1";
const IDB_STORE = "blocks";
const IDB_META_STORE = "meta";

function openIdb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") {
            reject(new Error("IndexedDB unavailable"));
            return;
        }
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) {
                db.createObjectStore(IDB_STORE);
            }
            if (!db.objectStoreNames.contains(IDB_META_STORE)) {
                db.createObjectStore(IDB_META_STORE);
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
    });
}

function idbPut(db: IDBDatabase, storeName: string, key: string, value: unknown): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, "readwrite");
        tx.objectStore(storeName).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("IndexedDB write failed"));
    });
}

function idbGet<T>(db: IDBDatabase, storeName: string, key: string): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, "readonly");
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () => reject(req.error || new Error("IndexedDB read failed"));
    });
}

function sanitizeKey(name: string): string {
    return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "file";
}

interface OpfsWritableLike {
    write: (data: BufferSource) => Promise<void>;
    close: () => Promise<void>;
}

interface OpfsFileHandleLike {
    createWritable: () => Promise<OpfsWritableLike>;
    getFile: () => Promise<File>;
}

interface OpfsDirHandleLike {
    getDirectoryHandle: (name: string, opts?: { create?: boolean }) => Promise<OpfsDirHandleLike>;
    getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<OpfsFileHandleLike>;
    removeEntry?: (name: string) => Promise<void>;
}

async function tryGetOpfsDir(): Promise<OpfsDirHandleLike | null> {
    const storage = navigator.storage as unknown as {
        getDirectory?: () => Promise<OpfsDirHandleLike>;
    };
    if (!storage || typeof storage.getDirectory !== "function") return null;
    try {
        const root = await storage.getDirectory();
        return await root.getDirectoryHandle("lanbridge-files", { create: true });
    } catch {
        return null;
    }
}

export class LanBlockFileWriter {
    public readonly transferId: string;
    public readonly fileName: string;
    public readonly mime: string;
    public readonly safeFileKey: string;
    public backend: "opfs" | "indexeddb" = "indexeddb";

    private pendingChunks: Uint8Array[] = [];
    private pendingBytes = 0;
    private blockCount = 0;
    private totalBytes = 0;

    private opfsDir: OpfsDirHandleLike | null = null;
    private opfsWritable: OpfsWritableLike | null = null;
    private idb: IDBDatabase | null = null;
    private initialized = false;

    constructor(transferId: string, fileName: string, mime: string) {
        this.transferId = transferId;
        this.fileName = fileName;
        this.mime = mime || "application/octet-stream";
        this.safeFileKey = `${sanitizeKey(transferId)}_${sanitizeKey(fileName)}`;
    }

    public async init(): Promise<"opfs" | "indexeddb"> {
        if (this.initialized) return this.backend;

        const dir = await tryGetOpfsDir();
        if (dir) {
            try {
                const handle = await dir.getFileHandle(this.safeFileKey, { create: true });
                const writable = await handle.createWritable();
                this.opfsDir = dir;
                this.opfsWritable = writable;
                this.backend = "opfs";
                this.initialized = true;
                return this.backend;
            } catch {
                // Fallback to IndexedDB
            }
        }

        this.idb = await openIdb();
        this.backend = "indexeddb";
        this.initialized = true;
        return this.backend;
    }

    public async appendChunk(chunk: Uint8Array): Promise<void> {
        if (!this.initialized) await this.init();
        this.pendingChunks.push(chunk);
        this.pendingBytes += chunk.byteLength;
        this.totalBytes += chunk.byteLength;

        if (this.pendingBytes >= COALESCE_BLOCK_BYTES) {
            await this.flushBlock();
        }
    }

    private async flushBlock(): Promise<void> {
        if (this.pendingBytes === 0) return;

        const block = new Uint8Array(this.pendingBytes);
        let offset = 0;
        for (const chunk of this.pendingChunks) {
            block.set(chunk, offset);
            offset += chunk.byteLength;
        }
        this.pendingChunks = [];
        this.pendingBytes = 0;

        if (this.backend === "opfs" && this.opfsWritable) {
            await this.opfsWritable.write(block);
        } else if (this.idb) {
            await idbPut(this.idb, IDB_STORE, `${this.safeFileKey}:${this.blockCount}`, block);
        }
        this.blockCount += 1;
    }

    public async finalize(): Promise<{ backend: "opfs" | "indexeddb"; savedKey: string; size: number }> {
        await this.flushBlock();
        if (this.backend === "opfs" && this.opfsWritable) {
            await this.opfsWritable.close();
            this.opfsWritable = null;
        } else if (this.idb) {
            await idbPut(this.idb, IDB_META_STORE, this.safeFileKey, {
                fileName: this.fileName,
                mime: this.mime,
                size: this.totalBytes,
                blockCount: this.blockCount,
            });
            this.idb.close();
            this.idb = null;
        }
        return {
            backend: this.backend,
            savedKey: this.safeFileKey,
            size: this.totalBytes,
        };
    }

    public async abort(): Promise<void> {
        this.pendingChunks = [];
        this.pendingBytes = 0;
        try {
            if (this.opfsWritable) {
                await this.opfsWritable.close();
                this.opfsWritable = null;
            }
            if (this.opfsDir && typeof this.opfsDir.removeEntry === "function") {
                await this.opfsDir.removeEntry(this.safeFileKey);
            }
        } catch {
            // Ignore cleanup failure
        }
        if (this.idb) {
            this.idb.close();
            this.idb = null;
        }
    }
}

export async function readSavedLanFile(
    savedKey: string,
    backend: "opfs" | "indexeddb",
    fallbackMime = "application/octet-stream"
): Promise<Blob | null> {
    if (backend === "opfs") {
        const dir = await tryGetOpfsDir();
        if (dir) {
            try {
                const handle = await dir.getFileHandle(savedKey);
                const file = await handle.getFile();
                return new Blob([await file.arrayBuffer()], { type: fallbackMime || file.type });
            } catch {
                // Fall through to IndexedDB check
            }
        }
    }

    try {
        const db = await openIdb();
        try {
            const meta = await idbGet<{ blockCount: number; mime: string }>(db, IDB_META_STORE, savedKey);
            if (!meta) return null;
            const parts: BlobPart[] = [];
            for (let i = 0; i < meta.blockCount; i++) {
                const block = await idbGet<Uint8Array>(db, IDB_STORE, `${savedKey}:${i}`);
                if (block) {
                    const copy = new Uint8Array(block.byteLength);
                    copy.set(block);
                    parts.push(copy);
                }
            }
            return new Blob(parts, { type: meta.mime || fallbackMime });
        } finally {
            db.close();
        }
    } catch {
        return null;
    }
}
