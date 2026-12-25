/**
 * Pure Procedural Web Audio API Stargate SG-1 Sound Engine
 *
 * Implements all seven Stargate SG-1 acoustic signatures cleanly with zero external audio fetches:
 * - DHD glyph button presses (crystalline-metallic chime + tactile thump across a Lydian scale)
 * - DHD central ruby dome press (heavy depression + resonant Ancient chord + energy surge)
 * - Stargate inner ring spinning (stone/naquadah grinding rumble + motor hum + glyph ratchet ticks)
 * - Chevron lock (pneumatic hiss + metallic slam + distinct Chevrons 1–6 vs resonant 7th Chevron)
 * - Gate activation / "Kawoosh" (4-phase intake -> soft-saturated sub-bass boom -> water/jet roar -> shimmer)
 * - Event horizon ambient hum (seamless low gravity drone + sweeping watery shimmer bed)
 * - Gate shutdown (watery vacuum collapse) & Dial abort (descending turbine power-down groan)
 */

// Lydian / suspended crystalline pitch set across ~1 octave (Hz)
const DHD_SCALE_HZ = [
  440.0,   // A4
  493.88,  // B4
  554.37,  // C#5
  622.25,  // D#5
  659.25,  // E5
  739.99,  // F#5
  830.61,  // G#5
  880.0,   // A5
];

export class StargateAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private softClipper: WaveShaperNode | null = null;

  private whiteNoiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;
  private brownNoiseBuf: AudioBuffer | null = null;

  private muted = false;
  private volume = 0.85;

  // Continuous loop handles
  private spinNodes: {
    gain: GainNode;
    rumbleSrc: AudioBufferSourceNode;
    scrapeSrc: AudioBufferSourceNode;
    hum1: OscillatorNode;
    hum2: OscillatorNode;
    humFilter: BiquadFilterNode;
    lfo: OscillatorNode;
  } | null = null;
  private ratchetAccumulator = 0;

  private humNodes: {
    gain: GainNode;
    sub1: OscillatorNode;
    sub2: OscillatorNode;
    subHarm: OscillatorNode;
    pad1: OscillatorNode;
    pad2: OscillatorNode;
    waterSrc: AudioBufferSourceNode;
    lfoAmp: OscillatorNode;
    lfoF1: OscillatorNode;
    lfoF2: OscillatorNode;
  } | null = null;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /** Must be called on a user gesture (click/keydown) to unlock Web Audio */
  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.16;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : this.volume;
      master.connect(compressor);
      compressor.connect(ctx.destination);
      this.masterGain = master;

      // Algorithmic 2.0s alpine/stone-clearing cavern reverb
      const convolver = ctx.createConvolver();
      convolver.buffer = this.createReverbIR(ctx, 2.0, 2.8);
      const reverbSend = ctx.createGain();
      reverbSend.gain.value = 0.26;
      reverbSend.connect(convolver);
      convolver.connect(master);
      this.reverbSend = reverbSend;

      // Soft tanh saturation for sub-bass weight on laptop/phone speakers
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.createSoftClipCurve();
      shaper.oversample = '2x';
      shaper.connect(master);
      this.softClipper = shaper;

      // Pre-generate 4-second reusable stereo noise buffers
      this.whiteNoiseBuf = this.createNoiseBuffer(ctx, 4.0, 'white');
      this.pinkNoiseBuf = this.createNoiseBuffer(ctx, 4.0, 'pink');
      this.brownNoiseBuf = this.createNoiseBuffer(ctx, 4.0, 'brown');
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private createSoftClipCurve(): Float32Array<ArrayBuffer> {
    const n = 1024;
    const curve = new Float32Array(new ArrayBuffer(n * 4));
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh(x * 2.4);
    }
    return curve;
  }

  private createReverbIR(ctx: AudioContext, durationSec: number, decay: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const white = Math.random() * 2 - 1;
        // Dampen highs faster over time for natural outdoor stone acoustics
        const coeff = 0.12 + 0.45 * (1 - t);
        lp += coeff * (white - lp);
        data[i] = lp * Math.pow(1 - t, decay);
      }
    }
    return buf;
  }

  private createNoiseBuffer(
    ctx: AudioContext,
    durationSec: number,
    kind: 'white' | 'pink' | 'brown',
  ): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      let lastOut = 0;

      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        if (kind === 'white') {
          data[i] = white * 0.7;
        } else if (kind === 'pink') {
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
          b6 = white * 0.115926;
        } else {
          lastOut = (lastOut + 0.025 * white) / 1.025;
          data[i] = Math.max(-1, Math.min(1, lastOut * 3.2));
        }
      }
    }
    return buf;
  }

  /**
   * 1. DHD Glyph Button Press — resonant crystalline-metallic chime + soft ceramic thump
   */
  public playDhdButton(keyIndex: number, isInnerRing: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.reverbSend) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const baseFreq = DHD_SCALE_HZ[keyIndex % DHD_SCALE_HZ.length] * (isInnerRing ? 1.06 : 0.92);

    // Tactile key thump (140 -> 55 Hz)
    const thumpOsc = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thumpOsc.type = 'sine';
    thumpOsc.frequency.setValueAtTime(142, now);
    thumpOsc.frequency.exponentialRampToValueAtTime(52, now + 0.045);
    thumpGain.gain.setValueAtTime(0.0001, now);
    thumpGain.gain.linearRampToValueAtTime(0.24, now + 0.003);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    thumpOsc.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.09);

    // Crystalline chime partials (fundamental + fifth + octave + glass overtones 2.76x & 4.12x)
    const partials: Array<[number, number, number, OscillatorType]> = [
      [1.0, 0.22, 0.62, 'sine'],
      [1.5, 0.09, 0.45, 'triangle'],
      [2.0, 0.07, 0.38, 'sine'],
      [2.76, 0.045, 0.22, 'sine'],
      [4.12, 0.022, 0.16, 'sine'],
    ];

    for (const [ratio, amp, dur, type] of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(baseFreq * ratio, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(g);
      g.connect(this.masterGain);
      g.connect(this.reverbSend);
      osc.start(now);
      osc.stop(now + dur + 0.04);
    }
  }

  /**
   * 2. DHD Central Ruby Dome Press — deep mechanical thud + Ancient crystalline power chord + surge
   */
  public playDhdDome(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.reverbSend || !this.softClipper) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Heavy dome seating thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(118, now);
    thud.frequency.exponentialRampToValueAtTime(36, now + 0.11);
    thudGain.gain.setValueAtTime(0.001, now);
    thudGain.gain.linearRampToValueAtTime(0.45, now + 0.005);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    thud.connect(thudGain);
    thudGain.connect(this.softClipper);
    thud.start(now);
    thud.stop(now + 0.26);

    // Resonant Ancient chord (D3, A3, D4, A4 + glass shimmer)
    const chord = [146.83, 220.0, 293.66, 440.0, 880.0];
    chord.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx < 2 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.detune.setValueAtTime((idx % 2 === 0 ? 1 : -1) * 4, now);
      const amp = idx < 3 ? 0.14 : 0.075;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.035);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);
      osc.connect(g);
      g.connect(this.masterGain!);
      g.connect(this.reverbSend!);
      osc.start(now);
      osc.stop(now + 1.2);
    });

    // Sub-power commit surge (120 -> 460 Hz filter sweep)
    const surgeOsc = ctx.createOscillator();
    const surgeFilter = ctx.createBiquadFilter();
    const surgeGain = ctx.createGain();
    surgeOsc.type = 'sawtooth';
    surgeOsc.frequency.setValueAtTime(73.42, now);
    surgeFilter.type = 'lowpass';
    surgeFilter.Q.value = 3.2;
    surgeFilter.frequency.setValueAtTime(120, now);
    surgeFilter.frequency.exponentialRampToValueAtTime(480, now + 0.55);
    surgeFilter.frequency.exponentialRampToValueAtTime(160, now + 1.0);
    surgeGain.gain.setValueAtTime(0.0001, now);
    surgeGain.gain.linearRampToValueAtTime(0.16, now + 0.14);
    surgeGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);
    surgeOsc.connect(surgeFilter);
    surgeFilter.connect(surgeGain);
    surgeGain.connect(this.masterGain);
    surgeOsc.start(now);
    surgeOsc.stop(now + 1.1);
  }

  /**
   * 3. Stargate Inner Ring Spinning — continuous heavy stone/naquadah grinding + bearing hum + ratchets
   */
  public startRingSpin(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.brownNoiseBuf || !this.pinkNoiseBuf) return;
    if (this.spinNodes) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, now);
    bus.gain.linearRampToValueAtTime(0.42, now + 0.38);
    bus.connect(this.masterGain);

    // Layer 1: Low stone grinding rumble (65-130 Hz)
    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = this.brownNoiseBuf;
    rumbleSrc.loop = true;
    const rumbleBP = ctx.createBiquadFilter();
    rumbleBP.type = 'bandpass';
    rumbleBP.frequency.value = 95;
    rumbleBP.Q.value = 1.4;
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0.85;
    rumbleSrc.connect(rumbleBP);
    rumbleBP.connect(rumbleGain);
    rumbleGain.connect(bus);

    // Layer 2: Metallic bearing scrape (280-600 Hz) modulated by slow 1.1 Hz LFO
    const scrapeSrc = ctx.createBufferSource();
    scrapeSrc.buffer = this.pinkNoiseBuf;
    scrapeSrc.loop = true;
    const scrapeBP = ctx.createBiquadFilter();
    scrapeBP.type = 'bandpass';
    scrapeBP.frequency.value = 390;
    scrapeBP.Q.value = 2.0;
    const scrapeGain = ctx.createGain();
    scrapeGain.gain.value = 0.34;
    scrapeSrc.connect(scrapeBP);
    scrapeBP.connect(scrapeGain);
    scrapeGain.connect(bus);

    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    lfo.frequency.value = 1.15;
    lfoDepth.gain.value = 75;
    lfo.connect(lfoDepth);
    lfoDepth.connect(scrapeBP.frequency);

    // Layer 3: Heavy motor/bearing drone (52 Hz & 105.5 Hz)
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 220;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.22;
    humFilter.connect(humGain);
    humGain.connect(bus);

    const hum1 = ctx.createOscillator();
    hum1.type = 'sawtooth';
    hum1.frequency.setValueAtTime(44, now);
    hum1.frequency.linearRampToValueAtTime(53, now + 0.42);
    hum1.connect(humFilter);

    const hum2 = ctx.createOscillator();
    hum2.type = 'triangle';
    hum2.frequency.setValueAtTime(89, now);
    hum2.frequency.linearRampToValueAtTime(106.5, now + 0.42);
    hum2.connect(humFilter);

    rumbleSrc.start(now);
    scrapeSrc.start(now);
    hum1.start(now);
    hum2.start(now);
    lfo.start(now);

    this.ratchetAccumulator = 0;
    this.spinNodes = { gain: bus, rumbleSrc, scrapeSrc, hum1, hum2, humFilter, lfo };
  }

  /** Fires subtle mechanical glyph-track ratchet clacks proportional to angular velocity */
  public updateRingSpin(dt: number, angularSpeedRadPerSec: number): void {
    if (!this.spinNodes || !this.ctx || !this.masterGain || !this.whiteNoiseBuf) return;
    const glyphStepRad = (Math.PI * 2) / 39;
    this.ratchetAccumulator += Math.abs(angularSpeedRadPerSec) * dt;
    if (this.ratchetAccumulator >= glyphStepRad) {
      this.ratchetAccumulator -= glyphStepRad;
      this.triggerGlyphRatchetTick();
    }
  }

  private triggerGlyphRatchetTick(): void {
    if (!this.ctx || !this.masterGain || !this.whiteNoiseBuf) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1150 + Math.random() * 350;
    bp.Q.value = 3.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.065, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 3.0, 0.03);
  }

  public stopRingSpin(): void {
    if (!this.spinNodes || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const n = this.spinNodes;
    this.spinNodes = null;

    // Hydraulic brake pitch-down & ramp-out
    n.hum1.frequency.setTargetAtTime(36, now, 0.14);
    n.hum2.frequency.setTargetAtTime(72, now, 0.14);
    n.gain.gain.cancelScheduledValues(now);
    n.gain.gain.setValueAtTime(Math.max(0.001, n.gain.gain.value), now);
    n.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);

    const stopAt = now + 0.46;
    try {
      n.rumbleSrc.stop(stopAt);
      n.scrapeSrc.stop(stopAt);
      n.hum1.stop(stopAt);
      n.hum2.stop(stopAt);
      n.lfo.stop(stopAt);
    } catch {
      // Ignore already stopped nodes
    }
  }

  /**
   * 4. Chevron Lock — pneumatic hiss + heavy metallic CLUNK-KA-CHUNK + lock chime
   * Chevron 7 is heavier, deeper, with a chordal resonance & pre-kawoosh charge swell.
   */
  public playChevronLock(isSeventh: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.reverbSend || !this.softClipper || !this.whiteNoiseBuf) {
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Stage 1 (0.00 - 0.18s): Pneumatic / hydraulic release hiss
    const hiss = ctx.createBufferSource();
    hiss.buffer = this.whiteNoiseBuf;
    const hissHP = ctx.createBiquadFilter();
    hissHP.type = 'highpass';
    hissHP.frequency.value = 2600;
    const hissGain = ctx.createGain();
    hissGain.gain.setValueAtTime(0.0001, now);
    hissGain.gain.linearRampToValueAtTime(0.16, now + 0.015);
    hissGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    hiss.connect(hissHP);
    hissHP.connect(hissGain);
    hissGain.connect(this.masterGain);
    hiss.start(now, Math.random() * 2.5, 0.22);

    // Stage 2 (~0.21s): Heavy metallic slam ("KA-CHUNK")
    const slamT = now + 0.20;
    const punch = ctx.createOscillator();
    const punchGain = ctx.createGain();
    punch.type = 'sine';
    punch.frequency.setValueAtTime(isSeventh ? 145 : 168, slamT);
    punch.frequency.exponentialRampToValueAtTime(isSeventh ? 34 : 44, slamT + (isSeventh ? 0.14 : 0.09));
    punchGain.gain.setValueAtTime(0.001, slamT);
    punchGain.gain.linearRampToValueAtTime(isSeventh ? 0.72 : 0.48, slamT + 0.005);
    punchGain.gain.exponentialRampToValueAtTime(0.0001, slamT + (isSeventh ? 0.34 : 0.20));
    punch.connect(punchGain);
    punchGain.connect(this.softClipper);
    punch.start(slamT);
    punch.stop(slamT + 0.38);

    // Metallic clank partials
    const clankFreqs = isSeventh ? [360, 620, 1080, 2150] : [420, 710, 1180, 2350];
    for (const f of clankFreqs) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f;
      bp.Q.value = 7.5;
      osc.frequency.setValueAtTime(f, slamT);
      g.gain.setValueAtTime(0.0001, slamT);
      g.gain.linearRampToValueAtTime(isSeventh ? 0.12 : 0.085, slamT + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, slamT + (isSeventh ? 0.32 : 0.22));
      osc.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      g.connect(this.reverbSend);
      osc.start(slamT);
      osc.stop(slamT + 0.36);
    }

    // Energy lock glow chime
    const chimeT = slamT + 0.03;
    const chimeFreqs = isSeventh ? [110, 220, 330, 440] : [220, 330];
    for (const f of chimeFreqs) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, chimeT);
      const dur = isSeventh ? 0.95 : 0.38;
      g.gain.setValueAtTime(0.0001, chimeT);
      g.gain.linearRampToValueAtTime(isSeventh ? 0.13 : 0.095, chimeT + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, chimeT + dur);
      osc.connect(g);
      g.connect(this.masterGain);
      g.connect(this.reverbSend);
      osc.start(chimeT);
      osc.stop(chimeT + dur + 0.04);
    }

    // Extra rising charged thrum on 7th chevron bridging into Kawoosh
    if (isSeventh) {
      const charge = ctx.createOscillator();
      const chargeLP = ctx.createBiquadFilter();
      const chargeG = ctx.createGain();
      charge.type = 'sawtooth';
      charge.frequency.setValueAtTime(55, chimeT + 0.25);
      charge.frequency.exponentialRampToValueAtTime(110, chimeT + 0.95);
      chargeLP.type = 'lowpass';
      chargeLP.frequency.setValueAtTime(140, chimeT + 0.25);
      chargeLP.frequency.exponentialRampToValueAtTime(620, chimeT + 0.95);
      chargeG.gain.setValueAtTime(0.0001, chimeT + 0.25);
      chargeG.gain.linearRampToValueAtTime(0.18, chimeT + 0.85);
      chargeG.gain.exponentialRampToValueAtTime(0.0001, chimeT + 1.05);
      charge.connect(chargeLP);
      chargeLP.connect(chargeG);
      chargeG.connect(this.masterGain);
      charge.start(chimeT + 0.25);
      charge.stop(chimeT + 1.1);
    }
  }

  /**
   * 5. Gate Activation / "Kawoosh" (4-Phase Unstable Vortex, ~3.8s)
   */
  public playKawoosh(): void {
    this.unlock();
    if (
      !this.ctx ||
      !this.masterGain ||
      !this.reverbSend ||
      !this.softClipper ||
      !this.pinkNoiseBuf ||
      !this.brownNoiseBuf ||
      !this.whiteNoiseBuf
    ) {
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Phase 1 (0.00 - 0.35s): Pre-ignition vacuum intake swoosh
    const intake = ctx.createBufferSource();
    intake.buffer = this.pinkNoiseBuf;
    const intakeBP = ctx.createBiquadFilter();
    intakeBP.type = 'bandpass';
    intakeBP.Q.value = 2.4;
    intakeBP.frequency.setValueAtTime(280, now);
    intakeBP.frequency.exponentialRampToValueAtTime(1900, now + 0.33);
    const intakeG = ctx.createGain();
    intakeG.gain.setValueAtTime(0.0001, now);
    intakeG.gain.exponentialRampToValueAtTime(0.32, now + 0.32);
    intakeG.gain.exponentialRampToValueAtTime(0.0001, now + 0.40);
    intake.connect(intakeBP);
    intakeBP.connect(intakeG);
    intakeG.connect(this.masterGain);
    intake.start(now, 0, 0.44);

    // Phase 2 (0.32 - 1.25s): Chest-rattling sub-bass boom through soft clipper
    const boomT = now + 0.32;
    const boom = ctx.createOscillator();
    const boomG = ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(118, boomT);
    boom.frequency.exponentialRampToValueAtTime(31, boomT + 0.52);
    boomG.gain.setValueAtTime(0.001, boomT);
    boomG.gain.linearRampToValueAtTime(0.85, boomT + 0.015);
    boomG.gain.exponentialRampToValueAtTime(0.0001, boomT + 1.15);
    boom.connect(boomG);
    boomG.connect(this.softClipper);
    boom.start(boomT);
    boom.stop(boomT + 1.2);

    // Phase 3 (0.34 - 2.95s): Massive turbulent rushing water / compressed-air roar
    const jet = ctx.createBufferSource();
    jet.buffer = this.pinkNoiseBuf;
    jet.loop = true;
    const jetBP = ctx.createBiquadFilter();
    jetBP.type = 'bandpass';
    jetBP.Q.value = 1.65;
    jetBP.frequency.setValueAtTime(240, boomT);
    jetBP.frequency.exponentialRampToValueAtTime(1450, boomT + 0.52);
    jetBP.frequency.exponentialRampToValueAtTime(520, boomT + 1.65);
    jetBP.frequency.exponentialRampToValueAtTime(240, boomT + 2.55);

    // Fast swirling water turbulence LFO on jet filter
    const turbLfo = ctx.createOscillator();
    const turbDepth = ctx.createGain();
    turbLfo.frequency.value = 6.2;
    turbDepth.gain.value = 210;
    turbLfo.connect(turbDepth);
    turbDepth.connect(jetBP.frequency);

    const jetG = ctx.createGain();
    jetG.gain.setValueAtTime(0.0001, boomT);
    jetG.gain.linearRampToValueAtTime(0.68, boomT + 0.14);
    jetG.gain.setValueAtTime(0.60, boomT + 1.35);
    jetG.gain.exponentialRampToValueAtTime(0.0001, boomT + 2.85);
    jet.connect(jetBP);
    jetBP.connect(jetG);
    jetG.connect(this.masterGain);
    jetG.connect(this.reverbSend);
    jet.start(boomT);
    turbLfo.start(boomT);
    jet.stop(boomT + 2.95);
    turbLfo.stop(boomT + 2.95);

    // Parallel deep thunderous water-body bed (brown noise)
    const thunder = ctx.createBufferSource();
    thunder.buffer = this.brownNoiseBuf;
    thunder.loop = true;
    const thunderLP = ctx.createBiquadFilter();
    thunderLP.type = 'lowpass';
    thunderLP.frequency.setValueAtTime(280, boomT);
    thunderLP.frequency.exponentialRampToValueAtTime(120, boomT + 2.4);
    const thunderG = ctx.createGain();
    thunderG.gain.setValueAtTime(0.0001, boomT);
    thunderG.gain.linearRampToValueAtTime(0.55, boomT + 0.18);
    thunderG.gain.exponentialRampToValueAtTime(0.0001, boomT + 2.6);
    thunder.connect(thunderLP);
    thunderLP.connect(thunderG);
    thunderG.connect(this.softClipper);
    thunder.start(boomT);
    thunder.stop(boomT + 2.7);

    // Phase 4 (1.45 - 3.70s): Crystalline high shimmer wash as vortex snaps back into puddle
    const shimT = now + 1.45;
    const shim = ctx.createBufferSource();
    shim.buffer = this.whiteNoiseBuf;
    const shimBP = ctx.createBiquadFilter();
    shimBP.type = 'bandpass';
    shimBP.Q.value = 3.2;
    shimBP.frequency.setValueAtTime(4200, shimT);
    shimBP.frequency.exponentialRampToValueAtTime(1900, shimT + 1.9);
    const shimG = ctx.createGain();
    shimG.gain.setValueAtTime(0.0001, shimT);
    shimG.gain.linearRampToValueAtTime(0.14, shimT + 0.45);
    shimG.gain.exponentialRampToValueAtTime(0.0001, shimT + 2.15);
    shim.connect(shimBP);
    shimBP.connect(shimG);
    shimG.connect(this.reverbSend);
    shimG.connect(this.masterGain);
    shim.start(shimT, 0.5, 2.25);
  }

  /**
   * 6. Event Horizon Ambient Hum — seamless liquid-gravity drone + undulating shimmer
   */
  public startEventHorizonHum(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.pinkNoiseBuf) return;
    if (this.humNodes) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, now);
    bus.gain.linearRampToValueAtTime(0.24, now + 0.9);
    bus.connect(this.masterGain);

    // Detuned sub-gravity drone (54 Hz + 54.6 Hz + 108 Hz)
    const sub1 = ctx.createOscillator();
    sub1.type = 'sine';
    sub1.frequency.value = 54.0;
    const sub2 = ctx.createOscillator();
    sub2.type = 'sine';
    sub2.frequency.value = 54.65;
    const subHarm = ctx.createOscillator();
    subHarm.type = 'triangle';
    subHarm.frequency.value = 108.0;

    const subGain = ctx.createGain();
    subGain.gain.value = 0.42;
    const subHarmGain = ctx.createGain();
    subHarmGain.gain.value = 0.14;

    sub1.connect(subGain);
    sub2.connect(subGain);
    subHarm.connect(subHarmGain);
    subHarmGain.connect(subGain);
    subGain.connect(bus);

    // Gentle 0.32 Hz amplitude throb
    const lfoAmp = ctx.createOscillator();
    const lfoAmpDepth = ctx.createGain();
    lfoAmp.frequency.value = 0.32;
    lfoAmpDepth.gain.value = 0.08;
    lfoAmp.connect(lfoAmpDepth);
    lfoAmpDepth.connect(subGain.gain);

    // Ethereal low-passed fifth halo (162 Hz + 243 Hz)
    const padLP = ctx.createBiquadFilter();
    padLP.type = 'lowpass';
    padLP.frequency.value = 460;
    const padGain = ctx.createGain();
    padGain.gain.value = 0.08;
    const pad1 = ctx.createOscillator();
    pad1.type = 'sine';
    pad1.frequency.value = 162;
    const pad2 = ctx.createOscillator();
    pad2.type = 'sine';
    pad2.frequency.value = 243;
    pad1.connect(padLP);
    pad2.connect(padLP);
    padLP.connect(padGain);
    padGain.connect(bus);

    // Dual sweeping watery shimmer bandpass filters
    const waterSrc = ctx.createBufferSource();
    waterSrc.buffer = this.pinkNoiseBuf;
    waterSrc.loop = true;

    const bp1 = ctx.createBiquadFilter();
    bp1.type = 'bandpass';
    bp1.frequency.value = 720;
    bp1.Q.value = 3.5;

    const bp2 = ctx.createBiquadFilter();
    bp2.type = 'bandpass';
    bp2.frequency.value = 1650;
    bp2.Q.value = 3.8;

    const lfoF1 = ctx.createOscillator();
    const lfoF1D = ctx.createGain();
    lfoF1.frequency.value = 0.19;
    lfoF1D.gain.value = 280;
    lfoF1.connect(lfoF1D);
    lfoF1D.connect(bp1.frequency);

    const lfoF2 = ctx.createOscillator();
    const lfoF2D = ctx.createGain();
    lfoF2.frequency.value = 0.31;
    lfoF2D.gain.value = 420;
    lfoF2.connect(lfoF2D);
    lfoF2D.connect(bp2.frequency);

    const waterG = ctx.createGain();
    waterG.gain.value = 0.24;
    waterSrc.connect(bp1);
    waterSrc.connect(bp2);
    bp1.connect(waterG);
    bp2.connect(waterG);
    waterG.connect(bus);

    sub1.start(now);
    sub2.start(now);
    subHarm.start(now);
    pad1.start(now);
    pad2.start(now);
    waterSrc.start(now);
    lfoAmp.start(now);
    lfoF1.start(now);
    lfoF2.start(now);

    this.humNodes = {
      gain: bus,
      sub1,
      sub2,
      subHarm,
      pad1,
      pad2,
      waterSrc,
      lfoAmp,
      lfoF1,
      lfoF2,
    };
  }

  public stopEventHorizonHum(fadeSec = 0.28): void {
    if (!this.humNodes || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const n = this.humNodes;
    this.humNodes = null;

    n.gain.gain.cancelScheduledValues(now);
    n.gain.gain.setValueAtTime(Math.max(0.0001, n.gain.gain.value), now);
    n.gain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSec);

    const stopAt = now + fadeSec + 0.05;
    for (const node of [n.sub1, n.sub2, n.subHarm, n.pad1, n.pad2, n.waterSrc, n.lfoAmp, n.lfoF1, n.lfoF2]) {
      try {
        node.stop(stopAt);
      } catch {
        // Ignore already stopped
      }
    }
  }

  /**
   * 7A. Gate Shutdown — watery vacuum collapse + descending whir + final bass snap-thump
   */
  public playShutdown(): void {
    this.unlock();
    this.stopEventHorizonHum(0.22);
    if (!this.ctx || !this.masterGain || !this.softClipper || !this.pinkNoiseBuf) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Watery vacuum sweep (2400 -> 170 Hz)
    const vac = ctx.createBufferSource();
    vac.buffer = this.pinkNoiseBuf;
    const vacBP = ctx.createBiquadFilter();
    vacBP.type = 'bandpass';
    vacBP.Q.value = 4.2;
    vacBP.frequency.setValueAtTime(2400, now);
    vacBP.frequency.exponentialRampToValueAtTime(170, now + 0.92);
    const vacG = ctx.createGain();
    vacG.gain.setValueAtTime(0.001, now);
    vacG.gain.linearRampToValueAtTime(0.38, now + 0.06);
    vacG.gain.exponentialRampToValueAtTime(0.0001, now + 0.98);
    vac.connect(vacBP);
    vacBP.connect(vacG);
    vacG.connect(this.masterGain);
    vac.start(now, 0.2, 1.05);

    // Descending energy whir (380 -> 54 Hz)
    const whir = ctx.createOscillator();
    const whirLP = ctx.createBiquadFilter();
    const whirG = ctx.createGain();
    whir.type = 'sawtooth';
    whir.frequency.setValueAtTime(375, now + 0.04);
    whir.frequency.exponentialRampToValueAtTime(54, now + 1.02);
    whirLP.type = 'lowpass';
    whirLP.frequency.setValueAtTime(1100, now + 0.04);
    whirLP.frequency.exponentialRampToValueAtTime(140, now + 1.02);
    whirG.gain.setValueAtTime(0.0001, now + 0.04);
    whirG.gain.linearRampToValueAtTime(0.18, now + 0.14);
    whirG.gain.exponentialRampToValueAtTime(0.0001, now + 1.08);
    whir.connect(whirLP);
    whirLP.connect(whirG);
    whirG.connect(this.masterGain);
    whir.start(now + 0.04);
    whir.stop(now + 1.12);

    // Final collapse thud at ~0.92s
    const thudT = now + 0.92;
    const thud = ctx.createOscillator();
    const thudG = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(135, thudT);
    thud.frequency.exponentialRampToValueAtTime(34, thudT + 0.18);
    thudG.gain.setValueAtTime(0.001, thudT);
    thudG.gain.linearRampToValueAtTime(0.55, thudT + 0.008);
    thudG.gain.exponentialRampToValueAtTime(0.0001, thudT + 0.30);
    thud.connect(thudG);
    thudG.connect(this.softClipper);
    thud.start(thudT);
    thud.stop(thudT + 0.34);
  }

  /**
   * 7B. Dial Abort / Failed Lock — descending power-down groan + hollow disengagement release
   */
  public playDialAbort(): void {
    this.unlock();
    this.stopRingSpin();
    if (!this.ctx || !this.masterGain || !this.reverbSend) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const groan = ctx.createOscillator();
    const groan2 = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();

    groan.type = 'sawtooth';
    groan.frequency.setValueAtTime(205, now);
    groan.frequency.exponentialRampToValueAtTime(42, now + 1.45);

    groan2.type = 'triangle';
    groan2.frequency.setValueAtTime(138, now);
    groan2.frequency.exponentialRampToValueAtTime(36, now + 1.45);

    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(860, now);
    lp.frequency.exponentialRampToValueAtTime(110, now + 1.45);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.55);

    groan.connect(lp);
    groan2.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    g.connect(this.reverbSend);

    groan.start(now);
    groan2.start(now);
    groan.stop(now + 1.6);
    groan2.stop(now + 1.6);
  }
}
