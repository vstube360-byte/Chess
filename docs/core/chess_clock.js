export class ChessClock {
    constructor(initialSeconds = 600, incrementSeconds = 0) {
        this.incrementSeconds = 0;
        this.activePlayer = "w";
        this.isRunning = false;
        this.timerId = null;
        this.lastTimestamp = 0;
        this.lowTimeWarningWhite = false;
        this.lowTimeWarningBlack = false;
        this.initialTime = initialSeconds;
        this.incrementSeconds = Math.max(0, incrementSeconds);
        this.whiteTime = initialSeconds;
        this.blackTime = initialSeconds;
    }
    setTime(initialSeconds, incrementSeconds = this.incrementSeconds) {
        this.pause();
        this.initialTime = initialSeconds;
        this.incrementSeconds = initialSeconds <= 0 ? 0 : Math.max(0, incrementSeconds);
        this.whiteTime = initialSeconds;
        this.blackTime = initialSeconds;
        this.activePlayer = "w";
        this.lowTimeWarningWhite = false;
        this.lowTimeWarningBlack = false;
        if (this.onTick) {
            this.onTick(this.whiteTime, this.blackTime, this.activePlayer);
        }
    }
    addIncrement(player) {
        if (this.initialTime <= 0 || this.incrementSeconds <= 0)
            return;
        if (player === "w") {
            this.whiteTime += this.incrementSeconds;
            if (this.whiteTime > 30)
                this.lowTimeWarningWhite = false;
        }
        else {
            this.blackTime += this.incrementSeconds;
            if (this.blackTime > 30)
                this.lowTimeWarningBlack = false;
        }
    }
    start() {
        if (this.initialTime <= 0)
            return;
        if (this.isRunning)
            return;
        this.isRunning = true;
        this.lastTimestamp = Date.now();
        this.timerId = window.setInterval(() => {
            const now = Date.now();
            const elapsed = (now - this.lastTimestamp) / 1000;
            this.lastTimestamp = now;
            if (this.activePlayer === "w") {
                this.whiteTime = Math.max(0, this.whiteTime - elapsed);
                if (this.whiteTime <= 30 && !this.lowTimeWarningWhite) {
                    this.lowTimeWarningWhite = true;
                    if (this.onLowTime)
                        this.onLowTime();
                }
                if (this.whiteTime <= 0) {
                    this.pause();
                    if (this.onTimeOut)
                        this.onTimeOut("w");
                }
            }
            else {
                this.blackTime = Math.max(0, this.blackTime - elapsed);
                if (this.blackTime <= 30 && !this.lowTimeWarningBlack) {
                    this.lowTimeWarningBlack = true;
                    if (this.onLowTime)
                        this.onLowTime();
                }
                if (this.blackTime <= 0) {
                    this.pause();
                    if (this.onTimeOut)
                        this.onTimeOut("b");
                }
            }
            if (this.onTick) {
                this.onTick(this.whiteTime, this.blackTime, this.activePlayer);
            }
        }, 100);
    }
    pause() {
        if (this.timerId !== null) {
            clearInterval(this.timerId);
            this.timerId = null;
        }
        this.isRunning = false;
    }
    switchTurn(turnPlayer, applyIncrementToPrev = false) {
        if (applyIncrementToPrev && this.isRunning) {
            const prevPlayer = turnPlayer === "w" ? "b" : "w";
            this.addIncrement(prevPlayer);
        }
        this.activePlayer = turnPlayer;
        this.lastTimestamp = Date.now();
        if (this.onTick) {
            this.onTick(this.whiteTime, this.blackTime, this.activePlayer);
        }
    }
    static formatTime(seconds) {
        if (seconds <= 0)
            return "0:00";
        const m = Math.floor(seconds / 60);
        const s = Math.floor(seconds % 60);
        const sStr = s < 10 ? `0${s}` : `${s}`;
        return `${m}:${sStr}`;
    }
    static parseControl(value) {
        if (value.includes("+")) {
            const [secStr, incStr] = value.split("+");
            return {
                seconds: Math.max(0, parseInt(secStr, 10) || 0),
                increment: Math.max(0, parseInt(incStr, 10) || 0)
            };
        }
        return {
            seconds: Math.max(0, parseInt(value, 10) || 0),
            increment: 0
        };
    }
}
