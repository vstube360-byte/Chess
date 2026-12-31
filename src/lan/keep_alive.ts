interface WakeLockSentinelLike {
    released: boolean;
    release: () => Promise<void>;
    addEventListener: (event: string, listener: () => void) => void;
}

export interface KeepAliveStatus {
    wakeLockActive: boolean;
    audioActive: boolean;
    pipActive: boolean;
}

export class LanKeepAliveManager {
    private wakeLockSentinel: WakeLockSentinelLike | null = null;
    private wakeLockDesired = false;
    private audioEl: HTMLAudioElement | null = null;
    private audioUrl: string | null = null;
    private pipCanvas: HTMLCanvasElement | null = null;
    private pipVideo: HTMLVideoElement | null = null;
    private pipRenderTimer: ReturnType<typeof setInterval> | null = null;
    private pipStateProvider: () => { title: string; line1: string; line2: string; healthy: boolean };
    private onStatusChange: (status: KeepAliveStatus) => void;

    constructor(
        pipStateProvider: () => { title: string; line1: string; line2: string; healthy: boolean },
        onStatusChange: (status: KeepAliveStatus) => void
    ) {
        this.pipStateProvider = pipStateProvider;
        this.onStatusChange = onStatusChange;

        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible" && this.wakeLockDesired && !this.wakeLockSentinel) {
                void this.requestWakeLock();
            }
        });
    }

    public getStatus(): KeepAliveStatus {
        const pipVideo = this.pipVideo;
        return {
            wakeLockActive: Boolean(this.wakeLockSentinel && !this.wakeLockSentinel.released),
            audioActive: Boolean(this.audioEl && !this.audioEl.paused),
            pipActive: Boolean(pipVideo && document.pictureInPictureElement === pipVideo),
        };
    }

    private emit(): void {
        this.onStatusChange(this.getStatus());
    }

    public async setWakeLock(enabled: boolean): Promise<boolean> {
        this.wakeLockDesired = enabled;
        if (!enabled) {
            await this.releaseWakeLock();
            return false;
        }
        return await this.requestWakeLock();
    }

    private async requestWakeLock(): Promise<boolean> {
        const nav = navigator as unknown as {
            wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
        };
        if (!nav.wakeLock || typeof nav.wakeLock.request !== "function") {
            this.emit();
            return false;
        }
        try {
            const sentinel = await nav.wakeLock.request("screen");
            this.wakeLockSentinel = sentinel;
            sentinel.addEventListener("release", () => {
                if (this.wakeLockSentinel === sentinel) {
                    this.wakeLockSentinel = null;
                    this.emit();
                }
            });
            this.emit();
            return true;
        } catch {
            this.emit();
            return false;
        }
    }

    private async releaseWakeLock(): Promise<void> {
        if (this.wakeLockSentinel) {
            try {
                await this.wakeLockSentinel.release();
            } catch {
                // Ignore
            }
            this.wakeLockSentinel = null;
        }
        this.emit();
    }

    /** Generate a tiny 1-second silent PCM WAV blob for optional looping keep-alive audio. */
    private createSilentWavUrl(): string {
        const sampleRate = 8000;
        const numSamples = sampleRate; // 1 second
        const buffer = new ArrayBuffer(44 + numSamples * 2);
        const view = new DataView(buffer);

        const writeStr = (offset: number, str: string) => {
            for (let i = 0; i < str.length; i++) {
                view.setUint8(offset + i, str.charCodeAt(i));
            }
        };

        writeStr(0, "RIFF");
        view.setUint32(4, 36 + numSamples * 2, true);
        writeStr(8, "WAVE");
        writeStr(12, "fmt ");
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true); // PCM
        view.setUint16(22, 1, true); // mono
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeStr(36, "data");
        view.setUint32(40, numSamples * 2, true);
        // Samples default to 0 (silent)

        const blob = new Blob([buffer], { type: "audio/wav" });
        return URL.createObjectURL(blob);
    }

    public async toggleSilentAudio(): Promise<boolean> {
        if (this.audioEl && !this.audioEl.paused) {
            this.stopSilentAudio();
            return false;
        }
        try {
            if (!this.audioUrl) {
                this.audioUrl = this.createSilentWavUrl();
            }
            if (!this.audioEl) {
                const audio = document.createElement("audio");
                audio.src = this.audioUrl;
                audio.loop = true;
                audio.volume = 0.001;
                audio.setAttribute("playsinline", "true");
                this.audioEl = audio;
            }
            await this.audioEl.play();
            this.emit();
            return true;
        } catch {
            this.emit();
            return false;
        }
    }

    public stopSilentAudio(): void {
        if (this.audioEl) {
            try {
                this.audioEl.pause();
            } catch {
                // Ignore
            }
        }
        this.emit();
    }

    /** Manual-only Picture-in-Picture miniplayer (never triggered automatically). */
    public async togglePipMiniplayer(): Promise<boolean> {
        if (document.pictureInPictureElement) {
            try {
                await document.exitPictureInPicture();
            } catch {
                // Ignore
            }
            this.stopPipTimer();
            this.emit();
            return false;
        }

        if (!document.pictureInPictureEnabled) {
            this.emit();
            return false;
        }

        if (!this.pipCanvas) {
            const canvas = document.createElement("canvas");
            canvas.width = 320;
            canvas.height = 140;
            this.pipCanvas = canvas;
        }
        if (!this.pipVideo) {
            const video = document.createElement("video");
            video.muted = true;
            video.playsInline = true;
            video.style.position = "fixed";
            video.style.width = "1px";
            video.style.height = "1px";
            video.style.opacity = "0";
            video.style.pointerEvents = "none";
            const stream = this.pipCanvas.captureStream(2);
            video.srcObject = stream;
            video.addEventListener("leavepictureinpicture", () => {
                this.stopPipTimer();
                this.emit();
            });
            document.body.appendChild(video);
            this.pipVideo = video;
        }

        this.drawPipFrame();
        this.stopPipTimer();
        this.pipRenderTimer = setInterval(() => this.drawPipFrame(), 1000);

        try {
            await this.pipVideo.play();
            await this.pipVideo.requestPictureInPicture();
            this.emit();
            return true;
        } catch {
            this.stopPipTimer();
            this.emit();
            return false;
        }
    }

    private drawPipFrame(): void {
        const canvas = this.pipCanvas;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const info = this.pipStateProvider();
        ctx.fillStyle = "#161513";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.fillStyle = info.healthy ? "#81B64C" : "#E6A23C";
        ctx.beginPath();
        ctx.arc(24, 30, 8, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#FFFFFF";
        ctx.font = "bold 18px system-ui, sans-serif";
        ctx.fillText(info.title.slice(0, 24), 42, 36);

        ctx.fillStyle = "#D6D4D0";
        ctx.font = "15px system-ui, sans-serif";
        ctx.fillText(info.line1.slice(0, 34), 18, 76);

        ctx.fillStyle = "#9E9C97";
        ctx.font = "13px monospace";
        ctx.fillText(info.line2.slice(0, 38), 18, 108);
    }

    private stopPipTimer(): void {
        if (this.pipRenderTimer) {
            clearInterval(this.pipRenderTimer);
            this.pipRenderTimer = null;
        }
    }

    public async releaseAll(): Promise<void> {
        this.wakeLockDesired = false;
        await this.releaseWakeLock();
        this.stopSilentAudio();
        this.stopPipTimer();
        if (this.pipVideo && document.pictureInPictureElement === this.pipVideo) {
            try {
                await document.exitPictureInPicture();
            } catch {
                // Ignore
            }
        }
        this.emit();
    }
}
