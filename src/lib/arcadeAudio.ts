export type ArcadeSfxKind =
  | 'tap'
  | 'hit'
  | 'combo'
  | 'miss'
  | 'move'
  | 'capture'
  | 'crown'
  | 'launch'
  | 'gate_on'
  | 'win';

class SharedArcadeAudio {
  private ctx: AudioContext | null = null;

  private ensureCtx(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      if (!this.ctx) this.ctx = new Ctor();
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  play(kind: ArcadeSfxKind, muted: boolean, comboStreak = 1): void {
    if (muted) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;

    const now = ctx.currentTime;
    const tone = (
      freqStart: number,
      freqEnd: number,
      dur: number,
      wave: OscillatorType,
      vol: number,
      offset = 0
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freqStart, now + offset);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + offset + dur);
      }
      gain.gain.setValueAtTime(vol, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.02);
    };

    const pitchBoost = Math.min(1.5, 1 + Math.max(0, comboStreak - 1) * 0.06);

    switch (kind) {
      case 'tap':
        tone(460, 520, 0.06, 'sine', 0.05);
        break;
      case 'hit':
        tone(523.25 * pitchBoost, 659.25 * pitchBoost, 0.11, 'triangle', 0.075);
        break;
      case 'combo':
        tone(523.25 * pitchBoost, 659.25 * pitchBoost, 0.1, 'triangle', 0.08, 0);
        tone(783.99 * pitchBoost, 987.77 * pitchBoost, 0.14, 'triangle', 0.075, 0.07);
        break;
      case 'miss':
        tone(220, 140, 0.16, 'sawtooth', 0.055);
        break;
      case 'move':
        tone(175, 82, 0.09, 'triangle', 0.085);
        break;
      case 'capture':
        tone(310, 115, 0.14, 'sine', 0.11);
        tone(620, 440, 0.09, 'triangle', 0.05, 0.02);
        break;
      case 'crown':
        tone(523.25, 523.25, 0.09, 'triangle', 0.08, 0);
        tone(659.25, 659.25, 0.09, 'triangle', 0.08, 0.08);
        tone(1046.5, 1046.5, 0.18, 'triangle', 0.09, 0.16);
        break;
      case 'launch':
        tone(180, 540, 0.18, 'sine', 0.07);
        break;
      case 'gate_on':
        tone(440, 660, 0.09, 'sine', 0.065);
        break;
      case 'win':
        tone(523.25, 523.25, 0.1, 'triangle', 0.09, 0);
        tone(659.25, 659.25, 0.1, 'triangle', 0.09, 0.09);
        tone(783.99, 783.99, 0.11, 'triangle', 0.09, 0.18);
        tone(1046.5, 1046.5, 0.25, 'triangle', 0.1, 0.28);
        break;
    }
  }
}

export const arcadeAudio = new SharedArcadeAudio();
