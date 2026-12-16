export type SfxKind =
  | "click"
  | "rec-start"
  | "rec-stop"
  | "success"
  | "critical"
  | "fail"
  | "victory"
  | "defeat";

class SoundEngine {
  private ctx: AudioContext | null = null;
  private sfxEnabled = true;
  private bgmEnabled = false;
  private bgmDucked = false;
  private bgmMasterGain: GainNode | null = null;
  private bgmFilter: BiquadFilterNode | null = null;
  private bgmOscs: OscillatorNode[] = [];
  private bgmPulseTimer: number | null = null;
  private tension = 0.4;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public setSfxEnabled(v: boolean) {
    this.sfxEnabled = v;
  }

  public setBgmEnabled(v: boolean) {
    this.bgmEnabled = v;
    if (v) {
      this.startBgm();
    } else {
      this.stopBgm();
    }
  }

  public setBgmDucking(ducked: boolean) {
    this.bgmDucked = ducked;
    if (!this.ctx || !this.bgmMasterGain) return;
    const now = this.ctx.currentTime;
    const target = this.bgmEnabled ? (ducked ? 0.008 : 0.11) : 0;
    this.bgmMasterGain.gain.cancelScheduledValues(now);
    this.bgmMasterGain.gain.setTargetAtTime(target, now, 0.18);
  }

  public setTension(alertPercent: number) {
    this.tension = Math.max(0, Math.min(1, alertPercent / 100));
    if (this.ctx && this.bgmFilter) {
      const cutoff = 180 + this.tension * 420;
      this.bgmFilter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.4);
    }
  }

  private startBgm() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (this.bgmOscs.length > 0) {
      this.setBgmDucking(this.bgmDucked);
      return;
    }

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.setTargetAtTime(this.bgmDucked ? 0.008 : 0.11, ctx.currentTime, 0.5);

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 180 + this.tension * 420;
    filter.Q.value = 2.2;

    filter.connect(master);
    master.connect(ctx.destination);

    // Dark sci-fi ambient drone (D1 + A1 + F2 detuned pad)
    const freqs = [55, 82.41, 110.2, 164.81];
    const oscs: OscillatorNode[] = [];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = i < 2 ? "sawtooth" : "triangle";
      osc.frequency.value = freqs[i]!;
      osc.detune.value = (i - 1.5) * 4;
      g.gain.value = i < 2 ? 0.28 : 0.14;
      osc.connect(g);
      g.connect(filter);
      osc.start();
      oscs.push(osc);
    }

    this.bgmMasterGain = master;
    this.bgmFilter = filter;
    this.bgmOscs = oscs;

    // Subtle sonar-like heartbeat pulse every 2.2s
    let step = 0;
    const notes = [220, 261.63, 196, 174.61];
    this.bgmPulseTimer = window.setInterval(() => {
      if (!this.bgmEnabled || this.bgmDucked || !this.ctx || !this.bgmMasterGain) {
        return;
      }
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(notes[step % notes.length]!, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
      osc.connect(gain);
      gain.connect(this.bgmMasterGain);
      osc.start(now);
      osc.stop(now + 0.95);
      step++;
    }, 2200);
  }

  private stopBgm() {
    if (this.bgmPulseTimer !== null) {
      window.clearInterval(this.bgmPulseTimer);
      this.bgmPulseTimer = null;
    }
    for (const osc of this.bgmOscs) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // ignore
      }
    }
    this.bgmOscs = [];
    if (this.bgmFilter) {
      this.bgmFilter.disconnect();
      this.bgmFilter = null;
    }
    if (this.bgmMasterGain) {
      this.bgmMasterGain.disconnect();
      this.bgmMasterGain = null;
    }
  }

  public playSfx(kind: SfxKind) {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const tone = (
      freq: number,
      startOffset: number,
      dur: number,
      type: OscillatorType = "sine",
      vol = 0.14,
      endFreq?: number,
    ) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      if (endFreq) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, now + startOffset + dur);
      }
      g.gain.setValueAtTime(0.0001, now + startOffset);
      g.gain.linearRampToValueAtTime(vol, now + startOffset + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.02);
    };

    switch (kind) {
      case "click":
        tone(760, 0, 0.05, "triangle", 0.08);
        break;
      case "rec-start":
        tone(520, 0, 0.09, "sine", 0.14);
        tone(780, 0.09, 0.12, "sine", 0.14);
        break;
      case "rec-stop":
        tone(740, 0, 0.14, "sine", 0.12, 420);
        break;
      case "success":
        tone(523.25, 0, 0.14, "triangle", 0.13);
        tone(659.25, 0.1, 0.22, "triangle", 0.13);
        break;
      case "critical":
        tone(523.25, 0, 0.12, "triangle", 0.14);
        tone(659.25, 0.08, 0.12, "triangle", 0.14);
        tone(783.99, 0.16, 0.14, "triangle", 0.14);
        tone(1046.5, 0.24, 0.34, "sine", 0.16);
        break;
      case "fail":
        tone(220, 0, 0.18, "sawtooth", 0.1, 165);
        tone(155, 0.16, 0.24, "sawtooth", 0.1, 120);
        break;
      case "victory":
        tone(440, 0, 0.22, "triangle", 0.15);
        tone(554.37, 0.14, 0.24, "triangle", 0.15);
        tone(659.25, 0.28, 0.28, "triangle", 0.15);
        tone(880, 0.42, 0.75, "sine", 0.18);
        break;
      case "defeat":
        tone(260, 0, 0.22, "sawtooth", 0.12, 220);
        tone(195, 0.22, 0.25, "sawtooth", 0.12, 160);
        tone(130, 0.46, 0.65, "sawtooth", 0.14, 82);
        break;
    }
  }
}

export const soundEngine = new SoundEngine();
