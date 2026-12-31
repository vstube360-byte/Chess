import type { LanDecodedSignal, LanEncodedPayload } from "./types.js";

interface PakoGlobal {
    deflate: (data: Uint8Array, options?: { level?: number }) => Uint8Array;
    inflate: (data: Uint8Array) => Uint8Array;
}

interface QrCodeInstance {
    addData: (data: string) => void;
    make: () => void;
    createSvgTag: (cellSize?: number, margin?: number) => string;
    createDataURL: (cellSize?: number, margin?: number) => string;
    getModuleCount: () => number;
    isDark: (row: number, col: number) => boolean;
}

type QrCodeFactory = (typeNumber: number, errorCorrectionLevel: "L" | "M" | "Q" | "H") => QrCodeInstance;

type JsQrFn = (
    data: Uint8ClampedArray,
    width: number,
    height: number,
    options?: { inversionAttempts?: string }
) => { data: string } | null;

function getPako(): PakoGlobal | null {
    const g = window as unknown as { pako?: PakoGlobal };
    return g.pako && typeof g.pako.deflate === "function" && typeof g.pako.inflate === "function"
        ? g.pako
        : null;
}

function getQrFactory(): QrCodeFactory | null {
    const g = window as unknown as { qrcode?: QrCodeFactory };
    return typeof g.qrcode === "function" ? g.qrcode : null;
}

function getJsQr(): JsQrFn | null {
    const g = window as unknown as { jsQR?: JsQrFn };
    return typeof g.jsQR === "function" ? g.jsQR : null;
}

export function generateRandomHex(byteLength: number): string {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    let hex = "";
    for (let i = 0; i < bytes.length; i++) {
        hex += bytes[i].toString(16).padStart(2, "0");
    }
    return hex;
}

export function generatePeerId(): string {
    return `lb-${generateRandomHex(8)}`;
}

/** Generate a random 18-byte hex pairKey (36 lowercase hex characters). */
export function generatePairKey(): string {
    return generateRandomHex(18);
}

export function generateMessageUid(peerId: string): string {
    return `${peerId.slice(-6)}-${Date.now().toString(36)}-${generateRandomHex(4)}`;
}

function bytesToBase64(bytes: Uint8Array): string {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        const slice = bytes.subarray(i, i + chunkSize);
        binary += String.fromCharCode.apply(null, Array.from(slice));
    }
    return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
    const clean = b64.replace(/\s+/g, "");
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

/** Minify SDP text by trimming empty lines and redundant CRs while keeping valid WebRTC CRLF lines. */
export function minifySdp(sdp: string): string {
    const lines = sdp
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith("a=extmap-allow-mixed"));
    return lines.join("\r\n") + "\r\n";
}

function expandSdp(compactSdp: string): string {
    return compactSdp
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .join("\r\n") + "\r\n";
}

/**
 * Encode a session description into an LB1:Z:<base64> payload using pako zlib (level 9),
 * falling back to uncompressed LB1:R:<base64> when pako is unavailable.
 */
export function encodeLanSignal(data: LanDecodedSignal): LanEncodedPayload {
    const minified = {
        t: data.type === "offer" ? "o" : "a",
        s: minifySdp(data.sdp),
        p: data.peerId,
        n: data.displayName.slice(0, 32),
        ...(data.pairKey ? { k: data.pairKey } : {}),
    };
    const jsonBytes = new TextEncoder().encode(JSON.stringify(minified));

    const pako = getPako();
    if (pako) {
        try {
            const compressed = pako.deflate(jsonBytes, { level: 9 });
            const raw = `LB1:Z:${bytesToBase64(compressed)}`;
            return { raw, compressed: true, bytes: raw.length };
        } catch {
            // Fall through to uncompressed LB1:R:
        }
    }

    const raw = `LB1:R:${bytesToBase64(jsonBytes)}`;
    return { raw, compressed: false, bytes: raw.length };
}

/** Decode either an LB1:Z: (zlib) or LB1:R: (raw) payload string back into a signal object. */
export function decodeLanSignal(input: string): LanDecodedSignal {
    const trimmed = input.trim();
    let jsonBytes: Uint8Array;

    if (trimmed.startsWith("LB1:Z:")) {
        const b64 = trimmed.slice(6);
        const compressed = base64ToBytes(b64);
        const pako = getPako();
        if (!pako) {
            throw new Error("Compression library (pako) is unavailable to decode LB1:Z: payload.");
        }
        jsonBytes = pako.inflate(compressed);
    } else if (trimmed.startsWith("LB1:R:")) {
        const b64 = trimmed.slice(6);
        jsonBytes = base64ToBytes(b64);
    } else {
        throw new Error("Invalid LanBridge code. Expected a string starting with LB1:Z: or LB1:R:");
    }

    const parsed = JSON.parse(new TextDecoder().decode(jsonBytes)) as Record<string, unknown>;
    const t = parsed.t;
    const s = parsed.s;
    const p = parsed.p;
    const n = parsed.n;
    const k = parsed.k;

    if ((t !== "o" && t !== "a") || typeof s !== "string" || typeof p !== "string") {
        throw new Error("Malformed LanBridge session description payload.");
    }

    return {
        type: t === "o" ? "offer" : "answer",
        sdp: expandSdp(s),
        peerId: p.slice(0, 48),
        displayName: typeof n === "string" && n.trim() ? n.trim().slice(0, 32) : "LAN Player",
        pairKey: typeof k === "string" && /^[a-f0-9]{16,64}$/i.test(k) ? k.toLowerCase() : undefined,
    };
}

/** Render a crisp QR code SVG element safely into a container (no innerHTML injection). */
export function renderQrInto(container: HTMLElement, payload: string): boolean {
    container.textContent = "";
    const factory = getQrFactory();
    if (!factory) {
        const fallback = document.createElement("div");
        fallback.className = "lan-qr-fallback";
        fallback.textContent = "QR generator unavailable — copy the code below.";
        container.appendChild(fallback);
        return false;
    }

    try {
        // Error correction 'L' maximizes payload capacity for WebRTC SDP strings.
        const qr = factory(0, "L");
        qr.addData(payload);
        qr.make();

        const moduleCount = qr.getModuleCount();
        const margin = 4;
        const size = moduleCount + margin * 2;
        const svgNS = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(svgNS, "svg");
        svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
        svg.setAttribute("width", "100%");
        svg.setAttribute("height", "100%");
        svg.setAttribute("shape-rendering", "crispEdges");
        svg.classList.add("lan-qr-svg");

        const bg = document.createElementNS(svgNS, "rect");
        bg.setAttribute("width", String(size));
        bg.setAttribute("height", String(size));
        bg.setAttribute("fill", "#FFFFFF");
        svg.appendChild(bg);

        let pathData = "";
        for (let r = 0; r < moduleCount; r++) {
            for (let c = 0; c < moduleCount; c++) {
                if (qr.isDark(r, c)) {
                    pathData += `M${c + margin},${r + margin}h1v1h-1z`;
                }
            }
        }
        const path = document.createElementNS(svgNS, "path");
        path.setAttribute("d", pathData);
        path.setAttribute("fill", "#111111");
        svg.appendChild(path);

        container.appendChild(svg);
        return true;
    } catch {
        const fallback = document.createElement("div");
        fallback.className = "lan-qr-fallback";
        fallback.textContent = "Payload too large for single QR — use Copy / Paste below.";
        container.appendChild(fallback);
        return false;
    }
}

interface BarcodeDetectorLike {
    detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue: string }>>;
}

function getBarcodeDetector(): BarcodeDetectorLike | null {
    const g = window as unknown as {
        BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
    };
    if (typeof g.BarcodeDetector === "function") {
        try {
            return new g.BarcodeDetector({ formats: ["qr_code"] });
        } catch {
            return null;
        }
    }
    return null;
}

/** Decode a QR code from a canvas ImageData using native BarcodeDetector or jsQR fallback. */
export async function decodeQrFromCanvas(canvas: HTMLCanvasElement): Promise<string | null> {
    const detector = getBarcodeDetector();
    if (detector) {
        try {
            const codes = await detector.detect(canvas);
            if (codes.length > 0 && codes[0].rawValue) {
                return codes[0].rawValue;
            }
        } catch {
            // Fallback to jsQR below
        }
    }

    const jsQR = getJsQr();
    if (!jsQR) return null;

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const result = jsQR(imgData.data, imgData.width, imgData.height, {
        inversionAttempts: "attemptBoth",
    });
    return result ? result.data : null;
}

/** Decode a QR code from an uploaded image File. */
export async function decodeQrFromImageFile(file: File): Promise<string> {
    const objectUrl = URL.createObjectURL(file);
    try {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error("Could not load image file."));
            img.src = objectUrl;
        });

        const maxDim = 1200;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas unavailable.");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const decoded = await decodeQrFromCanvas(canvas);
        if (!decoded) {
            throw new Error("No QR code detected in the selected image.");
        }
        return decoded;
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}
