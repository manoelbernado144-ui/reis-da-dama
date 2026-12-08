export type WW2WeaponId = 'garand' | 'thompson' | 'kar98k';

export class WW2FpsAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private ambientGain: GainNode | null = null;
  private rumbleTimer: number | null = null;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.buildNoiseBuffer();
      this.startBattlefieldAmbience();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ambientGain && this.ctx) {
      this.ambientGain.gain.setTargetAtTime(muted ? 0 : 0.045, this.ctx.currentTime, 0.1);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private buildNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 1.5;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private startBattlefieldAmbience(): void {
    if (!this.ctx || !this.noiseBuffer) return;
    // Subtle Normandy wind & distant war rumble
    const wind = this.ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 180;
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.value = this.muted ? 0 : 0.045;
    this.ambientGain = gain;

    wind.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    wind.start();

    // Periodic distant artillery thump
    const scheduleRumble = () => {
      if (!this.ctx) return;
      const delay = 4500 + Math.random() * 6500;
      this.rumbleTimer = window.setTimeout(() => {
        this.playDistantArtillery();
        scheduleRumble();
      }, delay);
    };
    scheduleRumble();
  }

  private playDistantArtillery(): void {
    if (!this.ctx || !this.noiseBuffer || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(110, now);
    lp.frequency.exponentialRampToValueAtTime(42, now + 0.9);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.15);

    src.connect(lp);
    lp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 1.2);
  }

  public playGunshot(weapon: WW2WeaponId, distanceScale = 1, lastRoundPing = false): void {
    if (!this.ctx || !this.noiseBuffer || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const vol = Math.max(0.08, Math.min(1, distanceScale));

    // 1. Sharp supersonic crack (bandpass noise burst)
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(
      weapon === 'thompson' ? 1450 : weapon === 'kar98k' ? 1050 : 1220,
      now,
    );
    bp.frequency.exponentialRampToValueAtTime(240, now + (weapon === 'kar98k' ? 0.34 : 0.22));
    bp.Q.value = 0.85;

    const crackGain = this.ctx.createGain();
    const peak = (weapon === 'kar98k' ? 0.56 : weapon === 'garand' ? 0.48 : 0.36) * vol;
    crackGain.gain.setValueAtTime(peak, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + (weapon === 'kar98k' ? 0.42 : 0.26));

    crack.connect(bp);
    bp.connect(crackGain);
    crackGain.connect(this.ctx.destination);
    crack.start(now);
    crack.stop(now + 0.45);

    // 2. Low-end muzzle punch (sine drop)
    const punch = this.ctx.createOscillator();
    punch.type = 'triangle';
    punch.frequency.setValueAtTime(weapon === 'thompson' ? 170 : 138, now);
    punch.frequency.exponentialRampToValueAtTime(34, now + 0.14);

    const punchGain = this.ctx.createGain();
    punchGain.gain.setValueAtTime(0.42 * vol, now);
    punchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    punch.connect(punchGain);
    punchGain.connect(this.ctx.destination);
    punch.start(now);
    punch.stop(now + 0.17);

    // 3. Distant canyon/village echo tail
    const tail = this.ctx.createBufferSource();
    tail.buffer = this.noiseBuffer;
    const tailFilter = this.ctx.createBiquadFilter();
    tailFilter.type = 'lowpass';
    tailFilter.frequency.setValueAtTime(480, now + 0.06);
    tailFilter.frequency.exponentialRampToValueAtTime(140, now + 0.72);
    const tailGain = this.ctx.createGain();
    tailGain.gain.setValueAtTime(0.001, now);
    tailGain.gain.linearRampToValueAtTime(0.14 * vol, now + 0.08);
    tailGain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    tail.connect(tailFilter);
    tailFilter.connect(tailGain);
    tailGain.connect(this.ctx.destination);
    tail.start(now + 0.03);
    tail.stop(now + 0.78);

    // 4. Iconic M1 Garand en-bloc clip metallic PING on last round!
    if (weapon === 'garand' && lastRoundPing) {
      const ping1 = this.ctx.createOscillator();
      const ping2 = this.ctx.createOscillator();
      ping1.type = 'sine';
      ping2.type = 'sine';
      ping1.frequency.setValueAtTime(2840, now + 0.045);
      ping2.frequency.setValueAtTime(4290, now + 0.045);

      const pGain = this.ctx.createGain();
      pGain.gain.setValueAtTime(0.0001, now + 0.04);
      pGain.gain.linearRampToValueAtTime(0.19 * vol, now + 0.055);
      pGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.68);

      ping1.connect(pGain);
      ping2.connect(pGain);
      pGain.connect(this.ctx.destination);
      ping1.start(now + 0.045);
      ping2.start(now + 0.045);
      ping1.stop(now + 0.7);
      ping2.stop(now + 0.7);
    }
  }

  public playReload(weapon: WW2WeaponId): void {
    if (!this.ctx || !this.noiseBuffer || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const clicks = weapon === 'kar98k' ? [0.1, 0.45, 0.85, 1.25] : [0.12, 0.62, 1.05];
    for (let i = 0; i < clicks.length; i++) {
      const t = now + clicks[i];
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(i === clicks.length - 1 ? 620 : 380 + i * 90, t);
      osc.frequency.exponentialRampToValueAtTime(160, t + 0.045);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.06);
    }
  }

  public playFootstep(onCobble: boolean): void {
    if (!this.ctx || !this.noiseBuffer || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = onCobble ? 540 + Math.random() * 140 : 210 + Math.random() * 70;
    filter.Q.value = onCobble ? 2.2 : 1.1;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(onCobble ? 0.09 : 0.075, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.095);
  }

  public playImpact(surface: 'metal' | 'stone' | 'dirt' | 'flesh', headshot = false): void {
    if (!this.ctx || !this.noiseBuffer || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (surface === 'flesh') {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(headshot ? 1480 : 620, now);
      osc.frequency.exponentialRampToValueAtTime(headshot ? 940 : 280, now + 0.07);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(headshot ? 0.2 : 0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.09);
      return;
    }

    if (surface === 'metal' || surface === 'stone') {
      const ric = this.ctx.createOscillator();
      ric.type = 'triangle';
      ric.frequency.setValueAtTime(surface === 'metal' ? 2350 : 1450, now);
      ric.frequency.exponentialRampToValueAtTime(520, now + 0.13);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.085, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      ric.connect(g);
      g.connect(this.ctx.destination);
      ric.start(now);
      ric.stop(now + 0.15);
    } else {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 380;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      src.connect(lp);
      lp.connect(g);
      g.connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.11);
    }
  }

  public playDamageHit(): void {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.22);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public dispose(): void {
    if (this.rumbleTimer !== null) {
      window.clearTimeout(this.rumbleTimer);
      this.rumbleTimer = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
