/**
 * Sample-Backed Web Audio Engine for Stargate SG-1
 *
 * Plays audited ElevenLabs Sound Effects v2 clips (`public/audio/*.mp3`) through a Web Audio
 * API dynamics bus with pitch micro-variation across DHD keys, smooth crossfaded looping for
 * the spinning Stargate ring & active event horizon hum, and automatic procedural fallback if
 * an individual buffer is still loading or unavailable.
 */

type ClipId =
  | 'dhd_press_1'
  | 'dhd_press_2'
  | 'dhd_press_3'
  | 'dhd_dome'
  | 'gate_spin'
  | 'chevron_encode'
  | 'chevron_lock'
  | 'kawoosh'
  | 'event_horizon_loop'
  | 'gate_close'
  | 'dial_fail'
  | 'iris_close'
  | 'iris_open'
  | 'code_received'
  | 'iris_thud'
  | 'incoming_announce'
  | 'incoming_wormhole'
  | 'cat_meow'
  | 'cat_meow_squeaky'
  | 'cat_meow_throaty'
  | 'cat_meow_deep'
  | 'cat_meow_random'
  | 'cat_meow_goauld'
  | 'shiba_bark_1'
  | 'shiba_bark_2'
  | 'shiba_bark_3'
  | 'santa_hohoho'
  | 'santa_jaffa_kree'
  | 'ring_transporter'
  | 'gate_travel';

const CAT_MEOW_CLIPS: readonly ClipId[] = [
  'cat_meow',
  'cat_meow_squeaky',
  'cat_meow_throaty',
  'cat_meow_deep',
  'cat_meow_random',
];

const SHIBA_BARK_CLIPS: readonly ClipId[] = [
  'shiba_bark_1',
  'shiba_bark_2',
  'shiba_bark_3',
];

const CLIP_FILES: Readonly<Record<ClipId, string>> = {
  dhd_press_1: './audio/dhd_press_1.mp3',
  dhd_press_2: './audio/dhd_press_2.mp3',
  dhd_press_3: './audio/dhd_press_3.mp3',
  dhd_dome: './audio/dhd_dome.mp3',
  gate_spin: './audio/gate_spin.mp3',
  chevron_encode: './audio/chevron_encode.mp3',
  chevron_lock: './audio/chevron_lock.mp3',
  kawoosh: './audio/kawoosh.mp3',
  event_horizon_loop: './audio/event_horizon_loop.mp3',
  gate_close: './audio/gate_close.mp3',
  dial_fail: './audio/dial_fail.mp3',
  iris_close: './audio/iris_close.mp3',
  iris_open: './audio/iris_open.mp3',
  code_received: './audio/code_received.mp3',
  iris_thud: './audio/iris_thud.mp3',
  incoming_announce: './audio/incoming_announce.mp3',
  incoming_wormhole: './audio/incoming_wormhole.mp3',
  cat_meow: './audio/cat_meow.mp3',
  cat_meow_squeaky: './audio/cat_meow_squeaky.mp3',
  cat_meow_throaty: './audio/cat_meow_throaty.mp3',
  cat_meow_deep: './audio/cat_meow_deep.mp3',
  cat_meow_random: './audio/cat_meow_random.mp3',
  cat_meow_goauld: './audio/cat_meow_goauld.mp3',
  shiba_bark_1: './audio/shiba_bark_1.mp3',
  shiba_bark_2: './audio/shiba_bark_2.mp3',
  shiba_bark_3: './audio/shiba_bark_3.mp3',
  santa_hohoho: './audio/santa_hohoho.mp3',
  santa_jaffa_kree: './audio/santa_jaffa_kree.mp3',
  ring_transporter: './audio/ring_transporter.mp3',
  gate_travel: './audio/gate_travel.mp3',
};

const CORE_PRELOAD_CLIPS: readonly ClipId[] = [
  'dhd_press_1',
  'dhd_press_2',
  'dhd_press_3',
  'dhd_dome',
  'gate_spin',
  'chevron_encode',
  'chevron_lock',
  'kawoosh',
  'event_horizon_loop',
  'gate_close',
  'dial_fail',
  'iris_close',
  'iris_open',
];

interface ActiveLoop {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class StargateAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private readonly buffers = new Map<ClipId, AudioBuffer>();
  private readonly rawBytes = new Map<ClipId, ArrayBuffer>();
  private readonly inFlightFetches = new Map<ClipId, Promise<void>>();
  private fetchStarted = false;
  private decodeQueueRunning = false;

  private muted = false;
  private volume = 0.9;

  private spinLoop: ActiveLoop | null = null;
  private humLoop: ActiveLoop | null = null;
  private lastCatMeowIdx = -1;
  private lastShibaBarkIdx = -1;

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

  /**
   * Fetches core Stargate dialing/iris clips in small staggered batches so mobile browsers
   * aren't overwhelmed by 30 parallel network + decode requests; rare/visitor clips load on demand.
   */
  public preload(mobileMode = false): void {
    if (this.fetchStarted) return;
    this.fetchStarted = true;
    const ids: readonly ClipId[] = mobileMode
      ? CORE_PRELOAD_CLIPS
      : (Object.keys(CLIP_FILES) as ClipId[]);
    void this.fetchInBatches(ids, mobileMode ? 3 : 6);
  }

  private async fetchInBatches(ids: readonly ClipId[], batchSize: number): Promise<void> {
    for (let i = 0; i < ids.length; i += batchSize) {
      const slice = ids.slice(i, i + batchSize);
      await Promise.all(slice.map((id) => this.fetchSingleClip(id)));
    }
  }

  private fetchSingleClip(id: ClipId): Promise<void> {
    if (this.buffers.has(id) || this.rawBytes.has(id)) return Promise.resolve();
    const existing = this.inFlightFetches.get(id);
    if (existing) return existing;

    const p = (async () => {
      try {
        const resp = await fetch(CLIP_FILES[id]);
        if (!resp.ok) return;
        const arr = await resp.arrayBuffer();
        this.rawBytes.set(id, arr);
        if (this.ctx && !this.buffers.has(id)) {
          await this.decodeSingleClip(id);
        }
      } catch {
        // Graceful fallback if offline
      } finally {
        this.inFlightFetches.delete(id);
      }
    })();
    this.inFlightFetches.set(id, p);
    return p;
  }

  private async decodeSingleClip(id: ClipId): Promise<void> {
    if (!this.ctx || this.buffers.has(id)) return;
    const arr = this.rawBytes.get(id);
    if (!arr) return;
    try {
      const decoded = await this.ctx.decodeAudioData(arr.slice(0));
      this.buffers.set(id, decoded);
      this.rawBytes.delete(id);
    } catch {
      // Ignore malformed decode
    }
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -8;
      compressor.knee.value = 14;
      compressor.ratio.value = 4.5;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.14;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : this.volume;
      master.connect(compressor);
      compressor.connect(ctx.destination);
      this.masterGain = master;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    if (!this.decodeQueueRunning) {
      this.decodeQueueRunning = true;
      void this.decodeCachedBytesSequentially();
    }
  }

  private async decodeCachedBytesSequentially(): Promise<void> {
    try {
      const ids = Array.from(this.rawBytes.keys());
      for (const id of ids) {
        if (!this.ctx) break;
        await this.decodeSingleClip(id);
      }
    } finally {
      this.decodeQueueRunning = false;
    }
  }

  private playBufferOneShot(
    id: ClipId,
    gainLevel = 0.9,
    playbackRate = 1.0,
    offsetSec = 0,
  ): boolean {
    if (!this.ctx || !this.masterGain) return false;
    const buf = this.buffers.get(id);
    if (!buf) {
      // Fetch & decode on demand if this was a lazy mobile clip, then play once ready
      void this.fetchSingleClip(id).then(() => {
        if (!this.ctx || !this.masterGain) return;
        const ready = this.buffers.get(id);
        if (!ready) return;
        const now = this.ctx.currentTime;
        const src = this.ctx.createBufferSource();
        src.buffer = ready;
        src.playbackRate.setValueAtTime(playbackRate, now);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(gainLevel, now);
        src.connect(g);
        g.connect(this.masterGain);
        src.start(now, Math.min(offsetSec, Math.max(0, ready.duration - 0.05)));
      });
      return true;
    }

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(playbackRate, now);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainLevel, now);
    src.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.min(offsetSec, Math.max(0, buf.duration - 0.05)));
    return true;
  }

  private startBufferLoop(id: ClipId, targetGain: number, fadeInSec: number): ActiveLoop | null {
    if (!this.ctx || !this.masterGain) return null;
    const buf = this.buffers.get(id);
    if (!buf) return null;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(targetGain, now + fadeInSec);
    src.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    return { source: src, gain: g };
  }

  private stopLoopHandle(loop: ActiveLoop | null, fadeOutSec: number): void {
    if (!loop || !this.ctx) return;
    const now = this.ctx.currentTime;
    loop.gain.gain.cancelScheduledValues(now);
    loop.gain.gain.setValueAtTime(Math.max(0.0001, loop.gain.gain.value), now);
    loop.gain.gain.exponentialRampToValueAtTime(0.0001, now + fadeOutSec);
    try {
      loop.source.stop(now + fadeOutSec + 0.05);
    } catch {
      // Ignore already stopped
    }
  }

  private playFallbackTone(freq: number, dur: number, gainLevel: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainLevel, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  public playDhdButton(keyIndex: number, isInnerRing: boolean): void {
    this.unlock();
    const variants: readonly ClipId[] = ['dhd_press_1', 'dhd_press_2', 'dhd_press_3'];
    const clip = variants[keyIndex % variants.length];
    // Subtle organic musical pitch variation across the 38 keys (±7%)
    const step = ((keyIndex % 7) - 3) * 0.022 + (isInnerRing ? 0.025 : -0.015);
    const rate = 1.0 + step;
    if (!this.playBufferOneShot(clip, 0.85, rate)) {
      this.playFallbackTone(520 * rate, 0.25, 0.15);
    }
  }

  public playDhdDome(): void {
    this.unlock();
    if (!this.playBufferOneShot('dhd_dome', 0.95, 1.0)) {
      this.playFallbackTone(220, 0.55, 0.22);
    }
  }

  public startRingSpin(): void {
    this.unlock();
    if (this.spinLoop) return;
    this.spinLoop = this.startBufferLoop('gate_spin', 0.62, 0.25);
  }

  public updateRingSpin(_dt: number, angularSpeedRadPerSec: number): void {
    if (!this.spinLoop || !this.ctx) return;
    // Gently modulate playback speed to track physical acceleration & hydraulic braking!
    const norm = Math.max(0.75, Math.min(1.12, 0.78 + angularSpeedRadPerSec * 0.24));
    this.spinLoop.source.playbackRate.setTargetAtTime(norm, this.ctx.currentTime, 0.08);
  }

  public stopRingSpin(): void {
    if (!this.spinLoop) return;
    const handle = this.spinLoop;
    this.spinLoop = null;
    this.stopLoopHandle(handle, 0.30);
  }

  public playChevronLock(isSeventh: boolean): void {
    this.unlock();
    const clip: ClipId = isSeventh ? 'chevron_lock' : 'chevron_encode';
    if (!this.playBufferOneShot(clip, isSeventh ? 1.0 : 0.88, 1.0)) {
      this.playFallbackTone(isSeventh ? 110 : 165, 0.35, 0.22);
    }
  }

  public playKawoosh(): void {
    this.unlock();
    if (!this.playBufferOneShot('kawoosh', 1.0, 1.0)) {
      this.playFallbackTone(82, 1.1, 0.28);
    }
  }

  public startEventHorizonHum(): void {
    this.unlock();
    if (this.humLoop) return;
    // Subtle, calm background shimmer so the active wormhole never overwhelms the scene
    this.humLoop = this.startBufferLoop('event_horizon_loop', 0.15, 0.95);
  }

  public stopEventHorizonHum(fadeSec = 0.28): void {
    if (!this.humLoop) return;
    const handle = this.humLoop;
    this.humLoop = null;
    this.stopLoopHandle(handle, fadeSec);
  }

  public playShutdown(): void {
    this.unlock();
    this.stopEventHorizonHum(0.22);
    if (!this.playBufferOneShot('gate_close', 0.95, 1.0)) {
      this.playFallbackTone(140, 0.6, 0.22);
    }
  }

  public playDialAbort(): void {
    this.unlock();
    this.stopRingSpin();
    if (!this.playBufferOneShot('dial_fail', 0.9, 1.0)) {
      this.playFallbackTone(120, 0.7, 0.2);
    }
  }

  public playIrisClose(): void {
    this.unlock();
    if (!this.playBufferOneShot('iris_close', 0.95, 1.0)) {
      this.playFallbackTone(180, 0.45, 0.2);
    }
  }

  public playIrisOpen(): void {
    this.unlock();
    if (!this.playBufferOneShot('iris_open', 0.92, 1.0)) {
      this.playFallbackTone(240, 0.4, 0.18);
    }
  }

  public playCodeReceived(): void {
    this.unlock();
    if (!this.playBufferOneShot('code_received', 0.98, 1.0)) {
      this.playFallbackTone(620, 0.25, 0.14);
    }
  }

  public playIrisThud(): void {
    this.unlock();
    if (!this.playBufferOneShot('iris_thud', 1.55, 1.0)) {
      this.playFallbackTone(78, 0.42, 0.36);
    }
  }

  public playIncomingAnnounce(): void {
    this.unlock();
    if (!this.playBufferOneShot('incoming_announce', 0.96, 1.0)) {
      this.playFallbackTone(440, 0.35, 0.14);
    }
  }

  public playIncomingWormhole(): void {
    this.unlock();
    if (!this.playBufferOneShot('incoming_wormhole', 1.0, 1.0)) {
      this.playKawoosh();
    }
  }

  public playCatMeow(): void {
    this.unlock();
    let idx = Math.floor(Math.random() * CAT_MEOW_CLIPS.length);
    if (idx === this.lastCatMeowIdx && CAT_MEOW_CLIPS.length > 1) {
      idx = (idx + 1 + Math.floor(Math.random() * (CAT_MEOW_CLIPS.length - 1))) % CAT_MEOW_CLIPS.length;
    }
    this.lastCatMeowIdx = idx;
    const clip = CAT_MEOW_CLIPS[idx];
    if (!this.playBufferOneShot(clip, 0.94, 1.0)) {
      if (!this.playBufferOneShot('cat_meow', 0.92, 1.0)) {
        this.playFallbackTone(680, 0.28, 0.14);
      }
    }
  }

  public playGoauldCatMeow(): void {
    this.unlock();
    if (!this.playBufferOneShot('cat_meow_goauld', 1.0, 1.0)) {
      this.playFallbackTone(125, 0.7, 0.22);
    }
  }

  public playShibaBark(): void {
    this.unlock();
    let idx = Math.floor(Math.random() * SHIBA_BARK_CLIPS.length);
    if (idx === this.lastShibaBarkIdx && SHIBA_BARK_CLIPS.length > 1) {
      idx = (idx + 1 + Math.floor(Math.random() * (SHIBA_BARK_CLIPS.length - 1))) % SHIBA_BARK_CLIPS.length;
    }
    this.lastShibaBarkIdx = idx;
    const clip = SHIBA_BARK_CLIPS[idx];
    if (!this.playBufferOneShot(clip, 0.96, 1.0)) {
      this.playFallbackTone(480, 0.24, 0.16);
    }
  }

  public playSantaHoHoHo(): void {
    this.unlock();
    if (!this.playBufferOneShot('santa_hohoho', 0.96, 1.0)) {
      this.playFallbackTone(190, 0.45, 0.16);
    }
  }

  public playGoauldJaffaKree(): void {
    this.unlock();
    if (!this.playBufferOneShot('santa_jaffa_kree', 1.0, 1.0)) {
      this.playFallbackTone(95, 0.75, 0.22);
    }
  }

  public playRingTransporter(): void {
    this.unlock();
    if (!this.playBufferOneShot('ring_transporter', 0.96, 1.0)) {
      this.playFallbackTone(160, 1.4, 0.2);
    }
  }

  public playGateTravel(): void {
    this.unlock();
    if (!this.playBufferOneShot('gate_travel', 0.98, 1.0)) {
      this.playFallbackTone(210, 0.9, 0.22);
    }
  }
}
