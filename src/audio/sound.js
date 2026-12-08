// Procedural Web Audio API sound synthesizer (zero external audio files needed)

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterOut = null;
    this.noiseBuffer = null;
    this.muted = false;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      // Master compressor prevents harsh clipping during chain TNT explosions
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-14, this.ctx.currentTime);
      comp.knee.setValueAtTime(18, this.ctx.currentTime);
      comp.ratio.setValueAtTime(8, this.ctx.currentTime);
      comp.attack.setValueAtTime(0.003, this.ctx.currentTime);
      comp.release.setValueAtTime(0.18, this.ctx.currentTime);
      comp.connect(this.ctx.destination);
      this.masterOut = comp;

      // Pre-generate one reusable 1-second white noise buffer (zero per-sound GC!)
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * 1.0));
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  resume() {
    if (!this.muted && this.ctx && (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted')) {
      this.ctx.resume().catch(() => {});
    }
  }

  playNoiseBurst(duration, freq, q, gainPeak, type = 'bandpass') {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(q, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterOut || ctx.destination);
    const offset = Math.random() * 0.5;
    src.start(now, offset, duration + 0.02);
  }

  playBreak(material = 'stone') {
    const jitter = 0.9 + Math.random() * 0.2;
    if (material === 'glass') {
      this.playNoiseBurst(0.14, 2400 * jitter, 3.0, 0.16, 'highpass');
      return;
    }
    if (material === 'grass' || material === 'dirt' || material === 'sand') {
      this.playNoiseBurst(0.11, 520 * jitter, 1.2, 0.18);
      return;
    }
    if (material === 'wood') {
      this.playNoiseBurst(0.10, 420 * jitter, 2.2, 0.22);
      return;
    }
    // stone
    this.playNoiseBurst(0.11, 880 * jitter, 1.8, 0.20);
  }

  playPlace(material = 'stone') {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    const baseFreq = material === 'wood' ? 180 : material === 'glass' ? 520 : 145;
    osc.type = material === 'glass' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(baseFreq * (0.95 + Math.random() * 0.1), now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.55, now + 0.08);

    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(gain);
    gain.connect(this.masterOut || ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);

    this.playNoiseBurst(0.06, 600, 1.4, 0.08);
  }

  playStep(material = 'grass') {
    const jitter = 0.85 + Math.random() * 0.3;
    const freq = material === 'stone' ? 680 : material === 'wood' ? 380 : 420;
    this.playNoiseBurst(0.06, freq * jitter, 1.4, 0.055);
  }

  playSplash() {
    this.playNoiseBurst(0.22, 700, 0.9, 0.14, 'lowpass');
  }

  playSleepChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.11;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.12, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(gain);
      gain.connect(this.masterOut || ctx.destination);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  playFuse() {
    this.playNoiseBurst(0.45, 2200, 2.0, 0.12, 'bandpass');
  }

  playExplosion() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Deep sub-bass boom
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.55);
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc.connect(gain);
    gain.connect(this.masterOut || ctx.destination);
    osc.start(now);
    osc.stop(now + 0.62);

    // Crackle blast noise
    this.playNoiseBurst(0.65, 340, 0.7, 0.35, 'lowpass');
  }

  playMobHurt(type) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    if (type === 'villager') {
      // Classic nasal "Hmm!" villager sound
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(195, now);
      osc.frequency.linearRampToValueAtTime(220, now + 0.08);
      osc.frequency.linearRampToValueAtTime(175, now + 0.22);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(gain);
      gain.connect(this.masterOut || ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
      return;
    }
    if (type === 'cow') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(135, now);
      osc.frequency.exponentialRampToValueAtTime(92, now + 0.32);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(gain);
      gain.connect(this.masterOut || ctx.destination);
      osc.start(now);
      osc.stop(now + 0.35);
      return;
    }
    if (type === 'chicken') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.11);
      gain.gain.setValueAtTime(0.10, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(this.masterOut || ctx.destination);
      osc.start(now);
      osc.stop(now + 0.13);
      return;
    }
    if (type === 'zombie') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(68, now + 0.35);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      osc.connect(gain);
      gain.connect(this.masterOut || ctx.destination);
      osc.start(now);
      osc.stop(now + 0.40);
      return;
    }
    osc.type = type === 'pig' ? 'sawtooth' : 'triangle';
    const f0 = type === 'pig' ? 420 : 280;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.65, now + 0.16);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterOut || ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playHurt() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(170, now);
    osc.frequency.exponentialRampToValueAtTime(72, now + 0.16);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterOut || ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
    this.playNoiseBurst(0.08, 420, 1.2, 0.14);
  }

  playEat() {
    this.playNoiseBurst(0.09, 980, 1.8, 0.14);
    setTimeout(() => this.playNoiseBurst(0.08, 1180, 2.0, 0.12), 95);
  }

  playToolBreak() {
    this.playNoiseBurst(0.22, 1600, 1.5, 0.22, 'highpass');
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(80, now + 0.22);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.masterOut || ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playCraft() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [440, 659.25];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.06;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain);
      gain.connect(this.masterOut || ctx.destination);
      osc.start(t);
      osc.stop(t + 0.17);
    });
  }

  playPickup() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520 + Math.random() * 140, now);
    osc.frequency.exponentialRampToValueAtTime(1080, now + 0.08);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.masterOut || ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  playClick(high = true) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(high ? 580 : 390, now);
    osc.frequency.exponentialRampToValueAtTime(high ? 320 : 210, now + 0.045);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.masterOut || ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }
}
