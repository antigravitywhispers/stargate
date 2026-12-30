import { findCanonicalAddress, GLYPH_BY_ID, type GateAddress } from '../data/glyphs';

export type GatePhase =
  | 'IDLE'
  | 'DIALING_SPIN'
  | 'CHEVRON_LOCKING'
  | 'CHEVRON_CASCADE'
  | 'KAWOOSH'
  | 'ACTIVE'
  | 'SHUTTING_DOWN'
  | 'ABORTING';

export type WormholeDirection = 'none' | 'outgoing' | 'incoming';

export interface DialControllerHooks {
  getRingAngle: () => number;
  getRingAngleForGlyph: (glyphId: number) => number;
  setRingAngle: (angleRad: number) => void;
  setDialChevronGlow: (chevronNum: number, level: number) => void;
  setTopChevronClamp: (clamp01: number) => void;
  setTopChevronFlash: (level: number) => void;
  extinguishAllChevrons: () => void;
  setDhdKeyPressed: (glyphId: number, pressed: boolean) => void;
  triggerDhdDomePress: () => void;
  setDhdDomeState: (active: boolean, readyPreGlow: number) => void;
  resetDhd: () => void;
  triggerKawoosh: () => void;
  setEventHorizonActive: (active: boolean) => void;
  setShutdownProgress: (progress01: number) => void;
  resetVfx: () => void;
  playDhdButton: (keyIndex: number, isInnerRing: boolean) => void;
  playDhdDome: () => void;
  startRingSpin: () => void;
  updateRingSpin: (dt: number, angularSpeedRadPerSec: number) => void;
  stopRingSpin: () => void;
  playChevronLock: (isSeventh: boolean) => void;
  playKawoosh: () => void;
  playIncomingAnnounce?: () => void;
  playIncomingWormhole?: () => void;
  isIrisClosed?: () => boolean;
  isSameWorldAddress?: (address: GateAddress) => boolean;
  startEventHorizonHum: () => void;
  stopEventHorizonHum: () => void;
  playShutdown: () => void;
  playDialAbort: () => void;
  onStateChange: (snapshot: DialStateSnapshot) => void;
}

export interface DialStateSnapshot {
  phase: GatePhase;
  wormholeDirection: WormholeDirection;
  dialedGlyphs: readonly number[];
  lockedCount: number;
  currentTargetGlyph: number | null;
  activeDestination: string | null;
  statusMessage: string;
  canCloseOrAbort: boolean;
}

const TWO_PI = Math.PI * 2;

function normalizeAngle(rad: number): number {
  const m = rad % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

/**
 * Computes the signed angular delta from `fromRad` to `targetRad` in the chosen spin direction
 * (+1 = CCW / positive rotation, -1 = CW / negative rotation), ensuring a weighty minimum travel
 * so consecutive glyphs visibly spin the Stargate ring.
 */
export function computeSpinDelta(
  fromRad: number,
  targetRad: number,
  direction: 1 | -1,
  minTravelRad = (48 * Math.PI) / 180,
): number {
  const cur = normalizeAngle(fromRad);
  const tgt = normalizeAngle(targetRad);
  let delta = direction === 1 ? normalizeAngle(tgt - cur) : -normalizeAngle(cur - tgt);
  if (Math.abs(delta) < minTravelRad) {
    delta += direction * TWO_PI;
  }
  return delta;
}

/**
 * Deterministic finite state machine driving Milky Way Stargate dialing,
 * alternating inner-ring rotation, mechanical top-chevron locking, kawoosh vortex,
 * active event horizon, shutdown, and abort flows.
 */
export class DialController {
  private phase: GatePhase = 'IDLE';
  private wormholeDirection: WormholeDirection = 'none';
  private readonly dialedGlyphs: number[] = [];
  private readonly pendingQueue: number[] = [];
  private lockedCount = 0;
  private spinDirection: 1 | -1 = 1;
  private activeDestination: string | null = null;
  private statusMessage =
    'Click 6 glyphs on the Dial Home Device (DHD), then press the red center crystal.';

  // Spin state
  private currentGlyph: number | null = null;
  private spinStartAngle = 0;
  private spinDelta = 0;
  private spinDuration = 1.6;
  private spinElapsed = 0;

  // Lock / Cascade / Kawoosh / Shutdown / Abort timers
  private phaseElapsed = 0;
  private lockingChevronNum = 0;
  private lockSoundFired = false;
  private latchFired = false;
  private humStarted = false;
  private cascadeLitCount = 0;
  private cascadeIncomingLabel: string | null = null;

  // Auto-dial preset sequence
  private autoDialQueue: number[] = [];
  private autoDialCommitOrigin = false;
  private autoDialDelay = 0;

  private readonly hooks: DialControllerHooks;

  constructor(hooks: DialControllerHooks) {
    this.hooks = hooks;
    this.emitState();
  }

  public getSnapshot(): DialStateSnapshot {
    return {
      phase: this.phase,
      wormholeDirection: this.wormholeDirection,
      dialedGlyphs: [...this.dialedGlyphs],
      lockedCount: this.lockedCount,
      currentTargetGlyph: this.currentGlyph,
      activeDestination: this.activeDestination,
      statusMessage: this.statusMessage,
      canCloseOrAbort: this.phase !== 'IDLE' || this.dialedGlyphs.length > 0,
    };
  }

  /**
   * User clicked one of the 38 DHD glyph keys (glyphId 2..39).
   */
  public pressDhdGlyph(glyphId: number, keyIndex: number, isInnerRing: boolean): boolean {
    if (
      this.phase === 'CHEVRON_CASCADE' ||
      this.phase === 'KAWOOSH' ||
      this.phase === 'ACTIVE' ||
      this.phase === 'SHUTTING_DOWN' ||
      this.phase === 'ABORTING'
    ) {
      return false;
    }

    // Standard Milky Way address takes 6 destination glyphs before the Point of Origin (dome)
    if (this.dialedGlyphs.length >= 6) {
      this.statusMessage = 'All 6 coordinates entered — press the red center crystal to lock Chevron 7!';
      this.emitState();
      return false;
    }

    // Prevent duplicating an already pressed glyph in the same address
    if (this.dialedGlyphs.includes(glyphId)) {
      const name = GLYPH_BY_ID.get(glyphId)?.name ?? `Glyph ${glyphId}`;
      this.statusMessage = `${name} is already encoded in this address.`;
      this.emitState();
      return false;
    }

    this.hooks.playDhdButton(keyIndex, isInnerRing);
    this.hooks.setDhdKeyPressed(glyphId, true);

    this.dialedGlyphs.push(glyphId);
    this.pendingQueue.push(glyphId);

    // Pre-glow the red center dome once 6 coordinates are entered
    this.hooks.setDhdDomeState(false, this.dialedGlyphs.length >= 6 ? 1.0 : this.dialedGlyphs.length / 6);

    if (this.phase === 'IDLE') {
      this.startNextQueuedSpin();
    } else {
      const gName = GLYPH_BY_ID.get(glyphId)?.name ?? `Glyph ${glyphId}`;
      this.statusMessage = `Queued ${gName} (${this.dialedGlyphs.length}/6 coordinates)…`;
      this.emitState();
    }
    return true;
  }

  /**
   * User clicked the central ruby activation dome on the DHD.
   */
  public pressDhdDome(): void {
    this.hooks.triggerDhdDomePress();

    if (this.phase === 'ACTIVE') {
      this.shutdownWormhole();
      return;
    }

    if (
      this.phase === 'CHEVRON_CASCADE' ||
      this.phase === 'KAWOOSH' ||
      this.phase === 'SHUTTING_DOWN' ||
      this.phase === 'ABORTING'
    ) {
      return;
    }

    // If 6 destination glyphs are entered (and origin not yet queued), queue Point of Origin (Glyph 1)!
    if (this.dialedGlyphs.length === 6) {
      this.hooks.playDhdDome();
      this.hooks.setDhdDomeState(true, 1.0);
      this.dialedGlyphs.push(1); // Earth Point of Origin ("At")
      this.pendingQueue.push(1);
      if (this.phase === 'IDLE') {
        this.startNextQueuedSpin();
      } else {
        this.statusMessage = 'Point of Origin committed — locking final coordinates…';
        this.emitState();
      }
      return;
    }

    // Already committed 7th symbol and currently finishing spin/lock
    if (this.dialedGlyphs.length >= 7) {
      return;
    }

    // Fewer than 6 glyphs entered: realistic failed dial / abort feedback
    if (this.dialedGlyphs.length === 0) {
      this.hooks.playDhdDome();
      this.statusMessage = 'Select 6 destination glyphs on the DHD first, then press the red crystal.';
      this.emitState();
      return;
    }

    this.abortDial('Incomplete address (need 6 glyphs + center crystal) — powering down chevrons.');
  }

  /**
   * Auto-dials a canonical 7-symbol SG-1 address by pressing each DHD key in sequence
   * so the user watches the keys illuminate, ring spin, chevrons lock, and kawoosh erupt!
   */
  public dialPresetAddress(address: GateAddress): boolean {
    if (this.hooks.isSameWorldAddress?.(address)) {
      this.abortDial(`Cannot dial ${address.name} — you are already on that world!`);
      return false;
    }
    this.resetImmediate();
    this.autoDialQueue = [...address.glyphs];
    this.autoDialCommitOrigin = true;
    this.autoDialDelay = 0.08;
    this.statusMessage = `Dialing ${address.name} (${address.subtitle})…`;
    this.emitState();
    return true;
  }

  /**
   * Rapidly flashes/locks all 7 chevrons (~2.7s cascade) and then erupts into the unstable
   * vortex ("kawoosh") so users can inspect gate activation without waiting for a full spin dial.
   */
  public forceKawoosh(address?: GateAddress): boolean {
    if (address && this.hooks.isSameWorldAddress?.(address)) {
      this.abortDial(`Cannot dial ${address.name} — you are already on that world!`);
      return false;
    }
    this.resetImmediate();
    const coords = address ? [...address.glyphs, address.origin] : [27, 7, 15, 32, 12, 30, 1];
    for (const gId of coords) {
      this.dialedGlyphs.push(gId);
      if (gId >= 2) {
        this.hooks.setDhdKeyPressed(gId, true);
      }
    }
    this.hooks.setDhdDomeState(true, 1.0);
    this.lockedCount = 0;
    this.cascadeLitCount = 0;
    this.cascadeIncomingLabel = null;
    this.wormholeDirection = 'outgoing';
    this.phase = 'CHEVRON_CASCADE';
    this.phaseElapsed = 0;
    this.statusMessage = 'Powering chevrons for rapid activation…';
    this.emitState();
    return true;
  }

  /**
   * Triggers an unscheduled off-world incoming connection:
   *  1) Plays incoming off-world activation announcement (`incoming_announce.mp3`, ~2.87s) during the rapid 7-chevron cascade.
   *  2) Transitions directly into the incoming wormhole activation (`incoming_wormhole.mp3`) as the kawoosh erupts!
   */
  public triggerIncomingConnection(originLabel: string): void {
    this.resetImmediate();
    const coords = [27, 7, 15, 32, 12, 30, 1];
    for (const gId of coords) {
      this.dialedGlyphs.push(gId);
    }
    this.lockedCount = 0;
    this.cascadeLitCount = 0;
    this.cascadeIncomingLabel = originLabel;
    this.activeDestination = originLabel;
    this.wormholeDirection = 'incoming';
    this.phase = 'CHEVRON_CASCADE';
    this.phaseElapsed = 0;
    this.hooks.playIncomingAnnounce?.();
    this.statusMessage = `Unscheduled off-world activation! ${originLabel}`;
    this.emitState();
  }

  /**
   * Transitions an active wormhole to its receiving (one-way incoming) side after the traveler
   * steps through into a new world. Prevents walking back through until closed and re-dialed.
   */
  public markArrivedIncoming(originWorldName: string, arrivedWorldName: string): void {
    if (this.phase !== 'ACTIVE') return;
    this.wormholeDirection = 'incoming';
    this.activeDestination = originWorldName;
    this.statusMessage = `Arrived at ${arrivedWorldName} from ${originWorldName}! One-way incoming wormhole — close & dial out to travel again.`;
    this.emitState();
  }

  public shutdownWormhole(): void {
    if (this.phase !== 'ACTIVE') return;
    this.autoDialQueue = [];
    this.autoDialCommitOrigin = false;
    this.phase = 'SHUTTING_DOWN';
    this.phaseElapsed = 0;
    this.hooks.playShutdown();
    this.hooks.setDhdDomeState(false, 0);
    this.statusMessage = 'Wormhole disengaging…';
    this.emitState();
  }

  public abortOrClose(): void {
    if (this.phase === 'ACTIVE') {
      this.shutdownWormhole();
    } else if (this.phase === 'KAWOOSH' || this.phase === 'CHEVRON_CASCADE') {
      this.resetImmediate();
    } else if (this.phase !== 'IDLE' || this.dialedGlyphs.length > 0) {
      this.abortDial('Dialing sequence aborted.');
    }
  }

  public abortDial(reason: string): void {
    this.autoDialQueue = [];
    this.autoDialCommitOrigin = false;
    this.pendingQueue.length = 0;
    this.currentGlyph = null;
    this.phase = 'ABORTING';
    this.wormholeDirection = 'none';
    this.phaseElapsed = 0;
    this.hooks.stopRingSpin();
    this.hooks.playDialAbort();
    this.hooks.setTopChevronClamp(0);
    this.hooks.extinguishAllChevrons();
    this.hooks.resetDhd();
    this.statusMessage = reason;
    this.emitState();
  }

  public resetImmediate(): void {
    this.autoDialQueue = [];
    this.autoDialCommitOrigin = false;
    this.pendingQueue.length = 0;
    this.dialedGlyphs.length = 0;
    this.lockedCount = 0;
    this.currentGlyph = null;
    this.activeDestination = null;
    this.wormholeDirection = 'none';
    this.phase = 'IDLE';
    this.phaseElapsed = 0;
    this.cascadeLitCount = 0;
    this.cascadeIncomingLabel = null;
    this.hooks.stopRingSpin();
    this.hooks.stopEventHorizonHum();
    this.hooks.extinguishAllChevrons();
    this.hooks.resetDhd();
    this.hooks.resetVfx();
    this.statusMessage =
      'Click 6 glyphs on the Dial Home Device (DHD), then press the red center crystal.';
    this.emitState();
  }

  private startNextQueuedSpin(): void {
    const nextGlyph = this.pendingQueue.shift();
    if (nextGlyph === undefined) {
      this.phase = 'IDLE';
      this.currentGlyph = null;
      if (this.dialedGlyphs.length === 6) {
        this.statusMessage = '6 chevrons encoded — press the red center crystal to establish wormhole!';
      }
      this.emitState();
      return;
    }

    this.currentGlyph = nextGlyph;
    this.spinStartAngle = this.hooks.getRingAngle();
    const targetAngle = this.hooks.getRingAngleForGlyph(nextGlyph);

    // Alternate CW/CCW direction for every glyph (screen-accurate SG-1 feel)
    this.spinDelta = computeSpinDelta(this.spinStartAngle, targetAngle, this.spinDirection);
    this.spinDirection = this.spinDirection === 1 ? -1 : 1;

    // Weighty interactive spin speed (~55 deg/s -> ~1.1 to 2.4s depending on distance)
    const speedRadPerSec = (68 * Math.PI) / 180;
    this.spinDuration = Math.max(0.95, Math.min(2.35, Math.abs(this.spinDelta) / speedRadPerSec));
    this.spinElapsed = 0;
    this.phase = 'DIALING_SPIN';
    this.hooks.startRingSpin();

    const chevronIdx = this.lockedCount + 1;
    const gName = GLYPH_BY_ID.get(nextGlyph)?.name ?? `Glyph ${nextGlyph}`;
    this.statusMessage = `Spinning to ${gName} for Chevron ${chevronIdx}…`;
    this.emitState();
  }

  public update(dt: number): void {
    // Handle staggered auto-dial button presses for Quick-Dial presets
    if (this.autoDialQueue.length > 0 || (this.autoDialCommitOrigin && this.dialedGlyphs.length === 6)) {
      this.autoDialDelay -= dt;
      if (this.autoDialDelay <= 0) {
        if (this.autoDialQueue.length > 0) {
          const gId = this.autoDialQueue.shift()!;
          const keyIndex = Math.max(0, gId - 2);
          this.pressDhdGlyph(gId, keyIndex, gId <= 20);
          this.autoDialDelay = 0.42;
        } else if (this.autoDialCommitOrigin && this.dialedGlyphs.length === 6) {
          this.autoDialCommitOrigin = false;
          this.pressDhdDome();
        }
      }
    }

    switch (this.phase) {
      case 'DIALING_SPIN': {
        this.spinElapsed += dt;
        const u = Math.min(1, this.spinElapsed / this.spinDuration);
        // Smooth cubic ease-in-out with weighty acceleration & hydraulic brake
        const eased = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
        const angle = this.spinStartAngle + this.spinDelta * eased;
        this.hooks.setRingAngle(angle);

        // Derivative of ease-in-out for synced glyph ratchet ticks
        const dEasedDu = u < 0.5 ? 12 * u * u : 12 * (1 - u) * (1 - u);
        const angularSpeed = (Math.abs(this.spinDelta) / this.spinDuration) * dEasedDu;
        this.hooks.updateRingSpin(dt, angularSpeed);

        if (u >= 1) {
          this.hooks.stopRingSpin();
          this.phase = 'CHEVRON_LOCKING';
          this.phaseElapsed = 0;
          this.lockingChevronNum = this.lockedCount + 1;
          this.lockSoundFired = false;
          this.latchFired = false;
          this.statusMessage =
            this.lockingChevronNum === 7
              ? 'Chevron 7… LOCKING!'
              : `Chevron ${this.lockingChevronNum} encoding…`;
          this.emitState();
        }
        break;
      }

      case 'CHEVRON_LOCKING': {
        this.phaseElapsed += dt;
        const t = this.phaseElapsed;
        const chevronIdx = this.lockingChevronNum;
        const isSeventh = chevronIdx === 7;

        if (!this.lockSoundFired) {
          this.lockSoundFired = true;
          this.hooks.playChevronLock(isSeventh);
        }

        // Top-chevron mechanical clamp slide down (0.14s -> 0.36s)
        if (t < 0.14) {
          this.hooks.setTopChevronClamp(0);
        } else if (t < 0.36) {
          const u = (t - 0.14) / 0.22;
          this.hooks.setTopChevronClamp(u * u);
        } else if (isSeventh) {
          // 7th chevron stays clamped down for the entire wormhole!
          this.hooks.setTopChevronClamp(1);
        } else if (t < 0.66) {
          this.hooks.setTopChevronClamp(1);
        } else if (t < 0.94) {
          const u = (t - 0.66) / 0.28;
          this.hooks.setTopChevronClamp(1 - u);
        } else {
          this.hooks.setTopChevronClamp(0);
        }

        // Latch light on slam (t >= 0.36s)
        if (!this.latchFired && t >= 0.36) {
          this.latchFired = true;
          this.lockedCount = chevronIdx;
          if (isSeventh) {
            this.hooks.setDialChevronGlow(7, 1.35);
          } else {
            this.hooks.setTopChevronFlash(1.15);
            this.hooks.setDialChevronGlow(chevronIdx, 1.0);
          }
          this.statusMessage = isSeventh
            ? 'Chevron 7 LOCKED! Unstable vortex incoming…'
            : `Chevron ${chevronIdx} encoded.`;
          this.emitState();
        }

        // Extinguish temporary top-chevron flash for chevrons 1..6 during retraction
        if (!isSeventh && t >= 0.68) {
          this.hooks.setTopChevronFlash(0);
        }

        const totalDur = isSeventh ? 1.25 : 1.04;
        if (t >= totalDur) {
          if (isSeventh) {
            this.beginKawoosh();
          } else {
            this.startNextQueuedSpin();
          }
        }
        break;
      }

      case 'CHEVRON_CASCADE': {
        this.phaseElapsed += dt;
        const isIncoming = this.cascadeIncomingLabel !== null;
        // Outgoing Force Kawoosh: brisk ~2.70s rapid chevron flash cascade.
        // Incoming visitors: play "Unscheduled off-world activation!" then all 7 chevron lock clips
        // back-to-back cleanly without overlap (~1.48s per chevron 1..6 + 2.1s for 7th chevron = ~11.0s total).
        const stepSec = isIncoming ? 1.48 : 0.34;
        const totalDur = isIncoming ? 11.0 : 2.70;
        const targetCount = Math.min(7, Math.floor(this.phaseElapsed / stepSec) + 1);

        while (this.cascadeLitCount < targetCount) {
          this.cascadeLitCount += 1;
          const c = this.cascadeLitCount;
          const isSeventh = c === 7;
          this.lockedCount = c;
          // Bright crisp activation flash on each chevron as it snaps online
          this.hooks.setDialChevronGlow(c, isSeventh ? 1.55 : 1.45);
          if (isSeventh) {
            this.hooks.setTopChevronClamp(1);
          } else {
            this.hooks.setTopChevronFlash(1.1);
          }
          this.hooks.playChevronLock(isSeventh);
          this.statusMessage = this.cascadeIncomingLabel
            ? `Incoming wormhole! Chevron ${c} locked — ${this.cascadeIncomingLabel}`
            : isSeventh
              ? 'Chevron 7 LOCKED! Unstable vortex incoming…'
              : `Chevron ${c} encoded…`;
          this.emitState();
        }

        // Smoothly settle each flashed chevron down to its steady active glow
        for (let c = 1; c <= this.cascadeLitCount; c++) {
          const age = this.phaseElapsed - (c - 1) * stepSec;
          const base = c === 7 ? 1.35 : 1.0;
          const flashExtra = Math.max(0, 1 - age / 0.24) * 0.45;
          this.hooks.setDialChevronGlow(c, base + flashExtra);
        }
        if (this.cascadeLitCount < 7) {
          const curAge = this.phaseElapsed - (this.cascadeLitCount - 1) * stepSec;
          this.hooks.setTopChevronFlash(curAge < 0.16 ? 1.0 : 0);
        } else {
          this.hooks.setTopChevronFlash(0);
        }

        if (this.phaseElapsed >= totalDur) {
          const incomingLabel = this.cascadeIncomingLabel;
          this.cascadeIncomingLabel = null;
          const irisClosed = this.hooks.isIrisClosed?.() ?? false;
          if (incomingLabel) {
            this.activeDestination = incomingLabel;
            if (irisClosed) {
              // Closed Titanium Iris suppresses the kawoosh completely — seal Event Horizon directly behind the Iris!
              this.phase = 'ACTIVE';
              this.phaseElapsed = 0;
              this.humStarted = true;
              this.hooks.setEventHorizonActive(true);
              this.hooks.startEventHorizonHum();
              this.hooks.setDialChevronGlow(7, 1.05);
              this.statusMessage = `Incoming wormhole active behind closed Iris (${incomingLabel}).`;
              this.emitState();
            } else {
              this.phase = 'KAWOOSH';
              this.phaseElapsed = 0;
              this.humStarted = false;
              this.hooks.triggerKawoosh();
              if (this.hooks.playIncomingWormhole) {
                this.hooks.playIncomingWormhole();
              } else {
                this.hooks.playKawoosh();
              }
              this.statusMessage = `Unscheduled off-world activation! ${incomingLabel}`;
              this.emitState();
            }
          } else {
            this.beginKawoosh();
          }
        }
        break;
      }

      case 'KAWOOSH': {
        this.phaseElapsed += dt;
        // Start steady event horizon ambient hum as the vortex recedes into the puddle
        if (!this.humStarted && this.phaseElapsed >= 2.25) {
          this.humStarted = true;
          this.hooks.startEventHorizonHum();
        }
        if (this.phaseElapsed >= 3.45) {
          this.phase = 'ACTIVE';
          this.phaseElapsed = 0;
          this.hooks.setEventHorizonActive(true);
          this.hooks.setDialChevronGlow(7, 1.05);
          this.statusMessage = this.activeDestination
            ? `Wormhole established to ${this.activeDestination}. Click the red dome or Close to shut down.`
            : 'Wormhole established to off-world coordinates. Click the red dome or Close to shut down.';
          this.emitState();
        }
        break;
      }

      case 'SHUTTING_DOWN': {
        this.phaseElapsed += dt;
        const progress = Math.min(1, this.phaseElapsed / 1.45);
        this.hooks.setShutdownProgress(progress);

        if (progress >= 0.65) {
          const dim = 1 - Math.min(1, (progress - 0.65) / 0.35);
          for (let c = 1; c <= 7; c++) {
            this.hooks.setDialChevronGlow(c, dim);
          }
          this.hooks.setTopChevronClamp(dim);
        }

        if (progress >= 1) {
          this.dialedGlyphs.length = 0;
          this.lockedCount = 0;
          this.currentGlyph = null;
          this.activeDestination = null;
          this.wormholeDirection = 'none';
          this.phase = 'IDLE';
          this.hooks.extinguishAllChevrons();
          this.hooks.resetDhd();
          this.hooks.resetVfx();
          this.statusMessage =
            'Wormhole closed. Click 6 glyphs on the DHD, then press the red center crystal.';
          this.emitState();
        }
        break;
      }

      case 'ABORTING': {
        this.phaseElapsed += dt;
        if (this.phaseElapsed >= 1.15) {
          this.dialedGlyphs.length = 0;
          this.lockedCount = 0;
          this.currentGlyph = null;
          this.activeDestination = null;
          this.wormholeDirection = 'none';
          this.phase = 'IDLE';
          this.emitState();
        }
        break;
      }

      case 'IDLE':
      case 'ACTIVE':
        break;
    }
  }

  private beginKawoosh(): void {
    const matched = findCanonicalAddress(this.dialedGlyphs);
    if (matched && this.hooks.isSameWorldAddress?.(matched)) {
      this.abortDial(`Chevron 7 will not lock! Cannot dial ${matched.name} from the same world.`);
      return;
    }
    this.activeDestination = matched ? matched.name : null;
    this.wormholeDirection = 'outgoing';
    if (this.hooks.isIrisClosed?.()) {
      // Closed Titanium Iris blocks the kawoosh — establish flat Event Horizon directly behind the Iris!
      this.phase = 'ACTIVE';
      this.phaseElapsed = 0;
      this.humStarted = true;
      this.hooks.setEventHorizonActive(true);
      this.hooks.startEventHorizonHum();
      this.hooks.setDialChevronGlow(7, 1.05);
      this.statusMessage = matched
        ? `Wormhole active to ${matched.name} behind closed Iris (kawoosh suppressed).`
        : 'Wormhole active behind closed Iris (kawoosh suppressed).';
      this.emitState();
      return;
    }
    this.phase = 'KAWOOSH';
    this.phaseElapsed = 0;
    this.humStarted = false;
    this.hooks.triggerKawoosh();
    this.hooks.playKawoosh();
    this.statusMessage = matched
      ? `Kawoosh! Opening wormhole to ${matched.name}…`
      : 'Kawoosh! Establishing off-world wormhole…';
    this.emitState();
  }

  private emitState(): void {
    this.hooks.onStateChange(this.getSnapshot());
  }
}
