import { describe, expect, it, vi } from 'vitest';
import { DialController, type DialControllerHooks } from '../src/controller/dialController';
import {
  canTraverseWormhole,
  chooseTransitDestination,
  detectEventHorizonCrossing,
  isSamePlaceAddress,
} from '../src/controller/wormholeTransit';
import { CANONICAL_ADDRESSES } from '../src/data/glyphs';
import { STARGATE_CENTER_Y, STARGATE_INNER_RADIUS } from '../src/scene/stargate';
import { WormholeTunnelScene } from '../src/scene/wormholeTunnel';

const ALL_ENVS = ['snowy-forest', 'abydos-desert', 'alien-jungle', 'sgc-bunker'] as const;

function makeMockHooks(overrides: Partial<DialControllerHooks> = {}): {
  hooks: DialControllerHooks;
  playDialAbort: ReturnType<typeof vi.fn>;
} {
  let ringAngle = 0;
  const playDialAbort = vi.fn();
  const hooks: DialControllerHooks = {
    getRingAngle: () => ringAngle,
    getRingAngleForGlyph: (g) => (g / 39) * Math.PI * 2,
    setRingAngle: (a) => {
      ringAngle = a;
    },
    setDialChevronGlow: vi.fn(),
    setTopChevronClamp: vi.fn(),
    setTopChevronFlash: vi.fn(),
    extinguishAllChevrons: vi.fn(),
    setDhdKeyPressed: vi.fn(),
    triggerDhdDomePress: vi.fn(),
    setDhdDomeState: vi.fn(),
    resetDhd: vi.fn(),
    triggerKawoosh: vi.fn(),
    setEventHorizonActive: vi.fn(),
    setShutdownProgress: vi.fn(),
    resetVfx: vi.fn(),
    playDhdButton: vi.fn(),
    playDhdDome: vi.fn(),
    startRingSpin: vi.fn(),
    updateRingSpin: vi.fn(),
    stopRingSpin: vi.fn(),
    playChevronLock: vi.fn(),
    playKawoosh: vi.fn(),
    startEventHorizonHum: vi.fn(),
    stopEventHorizonHum: vi.fn(),
    playShutdown: vi.fn(),
    playDialAbort,
    onStateChange: vi.fn(),
    ...overrides,
  };
  return { hooks, playDialAbort };
}

describe('Event Horizon crossing detection', () => {
  it('detects crossing from front (+Z) through center of the aperture into (-Z)', () => {
    const res = detectEventHorizonCrossing(
      { x: 0.2, y: STARGATE_CENTER_Y, z: 0.8 },
      { x: 0.2, y: STARGATE_CENTER_Y, z: -0.4 },
      STARGATE_CENTER_Y,
      STARGATE_INNER_RADIUS,
    );
    expect(res.crossed).toBe(true);
    expect(res.direction).toBe(-1);
    expect(res.entryX).toBeCloseTo(0.2, 4);
    expect(res.entryY).toBeCloseTo(STARGATE_CENTER_Y, 4);
  });

  it('detects crossing from back (-Z) into front (+Z) inside aperture', () => {
    const res = detectEventHorizonCrossing(
      { x: -0.6, y: STARGATE_CENTER_Y + 0.5, z: -0.5 },
      { x: -0.6, y: STARGATE_CENTER_Y + 0.5, z: 0.5 },
      STARGATE_CENTER_Y,
      STARGATE_INNER_RADIUS,
    );
    expect(res.crossed).toBe(true);
    expect(res.direction).toBe(1);
    expect(res.entryX).toBeCloseTo(-0.6, 4);
  });

  it('rejects movement staying on the same side of the Event Horizon plane', () => {
    const res = detectEventHorizonCrossing(
      { x: 0, y: STARGATE_CENTER_Y, z: 2.0 },
      { x: 0, y: STARGATE_CENTER_Y, z: 0.35 },
      STARGATE_CENTER_Y,
      STARGATE_INNER_RADIUS,
    );
    expect(res.crossed).toBe(false);
  });

  it('rejects crossing the z=0 plane outside the inner Stargate stone ring', () => {
    const res = detectEventHorizonCrossing(
      { x: STARGATE_INNER_RADIUS + 0.9, y: STARGATE_CENTER_Y, z: 1.0 },
      { x: STARGATE_INNER_RADIUS + 0.9, y: STARGATE_CENTER_Y, z: -1.0 },
      STARGATE_CENTER_Y,
      STARGATE_INNER_RADIUS,
    );
    expect(res.crossed).toBe(false);
  });

  it('interpolates oblique trajectories at z=0 to reject grazing misses outside the ring', () => {
    const miss = detectEventHorizonCrossing(
      { x: 1.2, y: STARGATE_CENTER_Y, z: 1.0 },
      { x: 5.2, y: STARGATE_CENTER_Y, z: -1.0 },
      STARGATE_CENTER_Y,
      STARGATE_INNER_RADIUS,
    );
    expect(miss.crossed).toBe(false);
  });
});

describe('One-way wormhole traversal & same-place dialing rules', () => {
  it('allows traversal only for ACTIVE, outgoing, unblocked wormholes', () => {
    expect(canTraverseWormhole('ACTIVE', 'outgoing', false)).toBe(true);
    expect(canTraverseWormhole('ACTIVE', 'incoming', false)).toBe(false);
    expect(canTraverseWormhole('ACTIVE', 'none', false)).toBe(false);
    expect(canTraverseWormhole('ACTIVE', 'outgoing', true)).toBe(false);
    expect(canTraverseWormhole('KAWOOSH', 'outgoing', false)).toBe(false);
    expect(canTraverseWormhole('IDLE', 'outgoing', false)).toBe(false);
  });

  it('identifies same-place planetary addresses for Abydos Desert and SGC Bunker', () => {
    expect(isSamePlaceAddress('abydos-desert', 'abydos')).toBe(true);
    expect(isSamePlaceAddress('abydos-desert', 'Abydos')).toBe(true);
    expect(isSamePlaceAddress('sgc-bunker', 'earth')).toBe(true);
    expect(isSamePlaceAddress('sgc-bunker', 'Earth (SGC)')).toBe(true);

    expect(isSamePlaceAddress('snowy-forest', 'abydos')).toBe(false);
    expect(isSamePlaceAddress('snowy-forest', 'earth')).toBe(false);
    expect(isSamePlaceAddress('abydos-desert', 'chulak')).toBe(false);
    expect(isSamePlaceAddress('abydos-desert', 'earth')).toBe(false);
  });

  it('routes Abydos to abydos-desert from off-world and NEVER ends up in the same world', () => {
    for (const startEnv of ['snowy-forest', 'alien-jungle', 'sgc-bunker'] as const) {
      expect(chooseTransitDestination(startEnv, ALL_ENVS, 'Abydos', () => 0.99)).toBe('abydos-desert');
      expect(chooseTransitDestination(startEnv, ALL_ENVS, '  abydos ', () => 0.0)).toBe('abydos-desert');
    }
    // Even if somehow invoked from abydos-desert with Abydos, never land in the same world
    expect(chooseTransitDestination('abydos-desert', ALL_ENVS, 'Abydos', () => 0.5)).not.toBe('abydos-desert');
  });

  it('picks a random different world (never the current one) when dialing non-Abydos addresses', () => {
    const seen = new Set<string>();
    const samples = 60;
    for (let i = 0; i < samples; i++) {
      const dest = chooseTransitDestination('snowy-forest', ALL_ENVS, 'Chulak', () => i / samples);
      expect(dest).not.toBe('snowy-forest');
      seen.add(dest);
    }
    expect(seen).toEqual(new Set(['abydos-desert', 'alien-jungle', 'sgc-bunker']));
  });

  it('rejects dialing Abydos via preset, forceKawoosh, or manual 7-glyph lock while already in abydos-desert', () => {
    const abydos = CANONICAL_ADDRESSES.find((a) => a.id === 'abydos')!;
    const { hooks, playDialAbort } = makeMockHooks({
      isSameWorldAddress: (addr) => isSamePlaceAddress('abydos-desert', addr.id),
    });
    const dc = new DialController(hooks);

    expect(dc.dialPresetAddress(abydos)).toBe(false);
    expect(dc.getSnapshot().phase).toBe('ABORTING');
    expect(playDialAbort).toHaveBeenCalledTimes(1);

    dc.resetImmediate();
    expect(dc.forceKawoosh(abydos)).toBe(false);
    expect(dc.getSnapshot().phase).toBe('ABORTING');
    expect(playDialAbort).toHaveBeenCalledTimes(2);

    // Manual 6 glyphs + dome for Abydos while on Abydos fails at Chevron 7!
    dc.resetImmediate();
    for (const g of abydos.glyphs) {
      dc.pressDhdGlyph(g, g - 2, g <= 20);
    }
    dc.pressDhdDome();
    for (let i = 0; i < 600; i++) {
      dc.update(0.05);
      if (dc.getSnapshot().phase === 'ABORTING') break;
    }
    expect(dc.getSnapshot().phase).toBe('ABORTING');
    expect(dc.getSnapshot().wormholeDirection).toBe('none');
    expect(playDialAbort).toHaveBeenCalledTimes(3);
  });

  it('marks arrived wormhole as one-way incoming and incoming connections as incoming', () => {
    const { hooks } = makeMockHooks();
    const dc = new DialController(hooks);
    const chulak = CANONICAL_ADDRESSES.find((a) => a.id === 'chulak')!;

    expect(dc.forceKawoosh(chulak)).toBe(true);
    for (let i = 0; i < 200; i++) {
      dc.update(0.05);
      if (dc.getSnapshot().phase === 'ACTIVE') break;
    }
    expect(dc.getSnapshot().phase).toBe('ACTIVE');
    expect(dc.getSnapshot().wormholeDirection).toBe('outgoing');

    dc.markArrivedIncoming('Snowy Forest', 'Alien Jungle');
    expect(dc.getSnapshot().phase).toBe('ACTIVE');
    expect(dc.getSnapshot().wormholeDirection).toBe('incoming');
    expect(dc.getSnapshot().activeDestination).toBe('Snowy Forest');

    dc.triggerIncomingConnection('Santa');
    expect(dc.getSnapshot().wormholeDirection).toBe('incoming');
  });
});

describe('Wormhole tunnel shader forward-motion phase velocity invariant', () => {
  it('ensures every depth-vs-time wave term rushes forward toward the camera (dd/dt < 0)', () => {
    const tunnel = new WormholeTunnelScene();
    const src = tunnel.getShaderSources().join('\n');
    // Match every linear phase expression `(±) (d|vDepth) * K (±) uTime * W` across vertex & fragment shaders.
    // For constant phase s1*K*d + s2*W*t = C, phase velocity dd/dt = -(s2*W)/(s1*K) is negative (toward camera)
    // iff s1 and s2 have the SAME sign!
    const phasePattern = /([+-]?)\s*\b(?:d|vDepth)\s*\*\s*(\d+(?:\.\d+)?)\s*([+-])\s*uTime\s*\*\s*(\d+(?:\.\d+)?)/g;
    const matches = Array.from(src.matchAll(phasePattern));
    expect(matches.length).toBeGreaterThanOrEqual(8);
    for (const m of matches) {
      const s1 = m[1] === '-' ? -1 : 1;
      const k = Number(m[2]);
      const s2 = m[3] === '-' ? -1 : 1;
      const w = Number(m[4]);
      const phaseVelocity = -(s2 * w) / (s1 * k);
      expect(phaseVelocity, `Wave term "${m[0]}" moves away from camera (dd/dt=${phaseVelocity})`).toBeLessThan(0);
    }
  });
});
